package com.circleup.auth.service;

import com.circleup.auth.exception.InvalidVerificationTokenException;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.EmailVerificationOtp;
import com.circleup.auth.model.PlatformRole;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.EmailVerificationOtpRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class EmailOtpServiceTest {

	private static final Instant NOW = Instant.parse("2026-12-30T10:00:00Z");

	private AuthUserRepository userRepo;
	private EmailVerificationOtpRepository otpRepo;
	private EmailOutboxService outboxService;
	private EmailOtpService service;
	private AuthUser user;
	private UUID userId;

	@BeforeEach
	void setUp() {
		userRepo = mock(AuthUserRepository.class);
		otpRepo = mock(EmailVerificationOtpRepository.class);
		outboxService = mock(EmailOutboxService.class);
		service = new EmailOtpService(
				userRepo,
				otpRepo,
				outboxService,
				Duration.ofMinutes(10),
				3,
				Duration.ofSeconds(60),
				5,
				Clock.fixed(NOW, ZoneOffset.UTC)
		);
		userId = UUID.randomUUID();
		user = new AuthUser("member@circleup.test", "hashed-pw", PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(user, "id", userId);
		user.setEmailVerified(false);
		when(userRepo.findByEmailIgnoreCase("member@circleup.test")).thenReturn(Optional.of(user));
		when(otpRepo.saveAndFlush(any(EmailVerificationOtp.class))).thenAnswer(inv -> inv.getArgument(0));
		when(userRepo.saveAndFlush(any(AuthUser.class))).thenAnswer(inv -> inv.getArgument(0));
	}

	@Test
	void issuesHashedOtpAndVerifiesSuccessfully() {
		service.issueAfterRegistration(user);

		ArgumentCaptor<String> codeCaptor = ArgumentCaptor.forClass(String.class);
		verify(outboxService).enqueueVerificationOtpEmail(eq("member@circleup.test"), codeCaptor.capture(), eq(NOW.plus(Duration.ofMinutes(10))));
		String rawOtp = codeCaptor.getValue();
		assertTrue(rawOtp.matches("^[0-9]{6}$"));

		ArgumentCaptor<EmailVerificationOtp> otpCaptor = ArgumentCaptor.forClass(EmailVerificationOtp.class);
		verify(otpRepo).saveAndFlush(otpCaptor.capture());
		EmailVerificationOtp stored = otpCaptor.getValue();
		assertEquals(EmailOtpService.hashOtp(userId, rawOtp), stored.getOtpHash());
		assertFalse(stored.getOtpHash().contains(rawOtp));

		when(otpRepo.findLatestByUserIdForUpdate(eq(userId), any(Pageable.class))).thenReturn(List.of(stored));

		service.verifyOtp("member@circleup.test", rawOtp);
		assertTrue(user.isEmailVerified());
		assertTrue(user.isEnabled());
		assertNotNull(stored.getConsumedAt());
	}

	@Test
	void rejectsIncorrectOtpAndInvalidatesAfterMaxAttempts() {
		EmailVerificationOtp stored = new EmailVerificationOtp(
				user, EmailOtpService.hashOtp(userId, "123456"), 3, NOW.plus(Duration.ofMinutes(10)), NOW
		);
		when(otpRepo.findLatestByUserIdForUpdate(eq(userId), any(Pageable.class))).thenReturn(List.of(stored));

		assertThrows(InvalidVerificationTokenException.class, () -> service.verifyOtp("member@circleup.test", "000001"));
		assertEquals(1, stored.getAttemptCount());
		assertThrows(InvalidVerificationTokenException.class, () -> service.verifyOtp("member@circleup.test", "000002"));
		assertEquals(2, stored.getAttemptCount());
		assertThrows(InvalidVerificationTokenException.class, () -> service.verifyOtp("member@circleup.test", "000003"));
		assertEquals(3, stored.getAttemptCount());
		assertNotNull(stored.getInvalidatedAt());
		assertFalse(user.isEmailVerified());
	}

	@Test
	void rejectsExpiredOtp() {
		EmailVerificationOtp expired = new EmailVerificationOtp(
				user, EmailOtpService.hashOtp(userId, "123456"), 5, NOW.minusSeconds(1), NOW.minus(Duration.ofMinutes(11))
		);
		when(otpRepo.findLatestByUserIdForUpdate(eq(userId), any(Pageable.class))).thenReturn(List.of(expired));

		assertThrows(InvalidVerificationTokenException.class, () -> service.verifyOtp("member@circleup.test", "123456"));
		assertFalse(user.isEmailVerified());
	}

	@Test
	void rejectsReusedOtp() {
		EmailVerificationOtp consumed = new EmailVerificationOtp(
				user, EmailOtpService.hashOtp(userId, "123456"), 5, NOW.plus(Duration.ofMinutes(5)), NOW.minusSeconds(30)
		);
		consumed.markConsumed(NOW.minusSeconds(10));
		when(otpRepo.findLatestByUserIdForUpdate(eq(userId), any(Pageable.class))).thenReturn(List.of(consumed));

		assertThrows(InvalidVerificationTokenException.class, () -> service.verifyOtp("member@circleup.test", "123456"));
	}

	@Test
	void enforcesResendCooldownAndHourlyLimitAndPreventsEnumeration() {
		// Unknown email silently returns (no enumeration leak)
		when(userRepo.findByEmailIgnoreCase("unknown@circleup.test")).thenReturn(Optional.empty());
		service.resendOtp("unknown@circleup.test");
		verify(outboxService, never()).enqueueVerificationOtpEmail(eq("unknown@circleup.test"), any(), any());

		// Within 60s cooldown -> suppressed
		EmailVerificationOtp recent = new EmailVerificationOtp(
				user, EmailOtpService.hashOtp(userId, "111111"), 5, NOW.plus(Duration.ofMinutes(9)), NOW.minusSeconds(30)
		);
		when(otpRepo.findTopByUserIdOrderByCreatedAtDesc(userId)).thenReturn(Optional.of(recent));
		service.resendOtp("member@circleup.test");
		verify(outboxService, never()).enqueueVerificationOtpEmail(any(), any(), any());

		// Past cooldown, but hourly limit reached -> suppressed
		EmailVerificationOtp older = new EmailVerificationOtp(
				user, EmailOtpService.hashOtp(userId, "111111"), 5, NOW.plus(Duration.ofMinutes(5)), NOW.minusSeconds(120)
		);
		when(otpRepo.findTopByUserIdOrderByCreatedAtDesc(userId)).thenReturn(Optional.of(older));
		when(otpRepo.countByUserIdAndCreatedAtAfter(eq(userId), any())).thenReturn(5L);
		service.resendOtp("member@circleup.test");
		verify(outboxService, never()).enqueueVerificationOtpEmail(any(), any(), any());

		// Past cooldown and under hourly cap -> sends new OTP
		when(otpRepo.countByUserIdAndCreatedAtAfter(eq(userId), any())).thenReturn(2L);
		service.resendOtp("member@circleup.test");
		verify(otpRepo).invalidateActiveOtpsForUser(userId, NOW);
		verify(outboxService).enqueueVerificationOtpEmail(eq("member@circleup.test"), any(), eq(NOW.plus(Duration.ofMinutes(10))));
	}
}
