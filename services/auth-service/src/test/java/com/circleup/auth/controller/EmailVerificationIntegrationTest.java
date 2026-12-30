package com.circleup.auth.controller;

import com.circleup.auth.exception.EmailDeliveryException;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.EmailVerificationToken;
import com.circleup.auth.model.EmailVerificationOtp;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.EmailOutboxRepository;
import com.circleup.auth.repository.EmailVerificationOtpRepository;
import com.circleup.auth.repository.EmailVerificationTokenRepository;
import com.circleup.auth.service.EmailOtpService;
import com.circleup.auth.service.EmailOutboxCryptoService;
import com.circleup.auth.service.EmailVerificationService;
import com.circleup.auth.service.UnconfiguredProdEmailVerificationSender;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.Instant;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.not;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "circleup.email-otp.resend-cooldown=0s")
@ActiveProfiles("test")
class EmailVerificationIntegrationTest {

	private static final String RESEND_MESSAGE =
			"If an unverified account exists for that email, a new verification code has been sent.";

	@Autowired
	private WebApplicationContext context;

	@Autowired
	private AuthUserRepository authUserRepository;

	@Autowired
	private EmailVerificationOtpRepository otpRepository;

	@Autowired
	private EmailVerificationTokenRepository tokenRepository;

	@Autowired
	private EmailOutboxRepository outboxRepository;

	@Autowired
	private EmailOutboxCryptoService cryptoService;

	@Autowired
	private EmailOtpService emailOtpService;

	private MockMvc mockMvc;

	@BeforeEach
	void setUp() {
		mockMvc = MockMvcBuilders.webAppContextSetup(context)
				.apply(springSecurity())
				.build();
	}

	@Test
	void registrationCreatesUnverifiedUserStoresHashedOtpAndVerifiesAtomically() throws Exception {
		String email = "ev.reg." + System.nanoTime() + "@circleup.test";
		register(email);

		AuthUser user = authUserRepository.findByEmailIgnoreCase(email).orElseThrow();
		assertThat(user.isEmailVerified()).isFalse();
		String rawOtp = AuthOtpTestSupport.latestOtp(outboxRepository, cryptoService, email);
		EmailVerificationOtp otp = otpRepository.findTopByUserIdOrderByCreatedAtDesc(user.getId()).orElseThrow();
		assertThat(otp.getOtpHash()).isEqualTo(EmailOtpService.hashOtp(user.getId(), rawOtp)).isNotEqualTo(rawOtp);

		mockMvc.perform(post("/api/auth/login")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","password":"StrongPassword123!"}
								""".formatted(email)))
				.andExpect(status().isForbidden());

		AuthOtpTestSupport.verifyRegistration(mockMvc, outboxRepository, cryptoService, email);
		assertThat(authUserRepository.findByEmailIgnoreCase(email).orElseThrow().isEmailVerified()).isTrue();
		mockMvc.perform(post("/api/auth/otp/verify")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","otp":"%s"}
								""".formatted(email, rawOtp)))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("INVALID_VERIFICATION_TOKEN"))
				.andExpect(content().string(not(org.hamcrest.Matchers.containsString(rawOtp))));
	}

	@Test
	void invalidAndExpiredOtpsAreRejected() throws Exception {
		mockMvc.perform(post("/api/auth/otp/verify")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"missing@circleup.test","otp":"123456"}
								"""))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("INVALID_VERIFICATION_TOKEN"));

		String email = "ev.exp." + System.nanoTime() + "@circleup.test";
		register(email);
		AuthUser user = authUserRepository.findByEmailIgnoreCase(email).orElseThrow();
		otpRepository.saveAndFlush(new EmailVerificationOtp(
				user,
				EmailOtpService.hashOtp(user.getId(), "123456"),
				5,
				Instant.now().minusSeconds(60),
				Instant.now().minusSeconds(3600)
		));

		mockMvc.perform(post("/api/auth/otp/verify")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","otp":"123456"}
								""".formatted(email)))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("INVALID_VERIFICATION_TOKEN"));
	}

	@Test
	void legacyVerificationLinkStillVerifiesPendingAccount() throws Exception {
		String email = "ev.legacy." + System.nanoTime() + "@circleup.test";
		register(email);
		AuthUser user = authUserRepository.findByEmailIgnoreCase(email).orElseThrow();
		String rawToken = "legacy-link-token-" + System.nanoTime();
		tokenRepository.saveAndFlush(new EmailVerificationToken(
				user,
				EmailVerificationService.sha256Hex(rawToken),
				Instant.now().plusSeconds(3600),
				Instant.now()
		));

		mockMvc.perform(post("/api/auth/verify-email")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"token":"%s"}
								""".formatted(rawToken)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.message").value("Email verified successfully."));
		assertThat(authUserRepository.findByEmailIgnoreCase(email).orElseThrow().isEmailVerified()).isTrue();
	}

	@Test
	void concurrentOtpVerificationAllowsOnlyOneWinner() throws Exception {
		String email = "ev.conc." + System.nanoTime() + "@circleup.test";
		register(email);
		String rawOtp = AuthOtpTestSupport.latestOtp(outboxRepository, cryptoService, email);

		CountDownLatch ready = new CountDownLatch(2);
		CountDownLatch go = new CountDownLatch(1);
		AtomicInteger successes = new AtomicInteger();
		AtomicInteger failures = new AtomicInteger();
		try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
			Runnable attempt = () -> {
				ready.countDown();
				try {
					go.await();
					emailOtpService.verifyOtp(email, rawOtp);
					successes.incrementAndGet();
				} catch (Exception ex) {
					failures.incrementAndGet();
				}
			};
			Future<?> first = pool.submit(attempt);
			Future<?> second = pool.submit(attempt);
			ready.await();
			go.countDown();
			first.get();
			second.get();
		}

		assertThat(successes.get()).isEqualTo(1);
		assertThat(failures.get()).isEqualTo(1);
	}

	@Test
	void resendInvalidatesOldCodeAndUsesUniformResponses() throws Exception {
		String unknownEmail = "unknown." + System.nanoTime() + "@circleup.test";
		mockMvc.perform(post("/api/auth/otp/resend")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s"}
								""".formatted(unknownEmail)))
				.andExpect(status().isAccepted())
				.andExpect(jsonPath("$.message").value(RESEND_MESSAGE));

		String email = "ev.resend." + System.nanoTime() + "@circleup.test";
		register(email);
		String firstOtp = AuthOtpTestSupport.latestOtp(outboxRepository, cryptoService, email);
		mockMvc.perform(post("/api/auth/otp/resend")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s"}
								""".formatted(email)))
				.andExpect(status().isAccepted())
				.andExpect(jsonPath("$.message").value(RESEND_MESSAGE));
		String secondOtp = AuthOtpTestSupport.latestOtp(outboxRepository, cryptoService, email);
		assertThat(secondOtp).isNotEqualTo(firstOtp);

		mockMvc.perform(post("/api/auth/otp/verify")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","otp":"%s"}
								""".formatted(email, firstOtp)))
				.andExpect(status().isBadRequest());
		AuthOtpTestSupport.verifyRegistration(mockMvc, outboxRepository, cryptoService, email);
	}

	@Test
	void unconfiguredProdSenderFailsFast() {
		UnconfiguredProdEmailVerificationSender prodSender = new UnconfiguredProdEmailVerificationSender();
		assertThatThrownBy(() -> prodSender.sendVerificationEmail(
				"user@circleup.test",
				"https://app.circleup.example/verify-email?token=secret",
				Instant.now().plusSeconds(3600)
		))
				.isInstanceOf(EmailDeliveryException.class)
				.hasMessageNotContaining("secret")
				.hasMessageNotContaining("user@circleup.test");
	}

	private void register(String email) throws Exception {
		mockMvc.perform(post("/api/auth/register")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","password":"StrongPassword123!"}
								""".formatted(email)))
				.andExpect(status().isAccepted());
	}
}
