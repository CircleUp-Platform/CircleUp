package com.circleup.auth.controller;

import com.circleup.auth.model.AuthUser;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.EmailOutboxRepository;
import com.circleup.auth.service.EmailOutboxCryptoService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "circleup.email-otp.enabled=true")
@ActiveProfiles("test")
@Transactional
class EmailOtpIntegrationTest {

	@Autowired
	private WebApplicationContext context;

	@Autowired
	private AuthUserRepository authUserRepository;

	@Autowired
	private EmailOutboxRepository outboxRepository;

	@Autowired
	private EmailOutboxCryptoService cryptoService;

	private MockMvc mockMvc;

	@BeforeEach
	void setUp() {
		mockMvc = MockMvcBuilders.webAppContextSetup(context)
				.apply(springSecurity())
				.build();
	}

	@Test
	void registrationRequiresOtpVerificationBeforeLogin() throws Exception {
		String email = "otp.integration." + System.nanoTime() + "@circleup.test";

		mockMvc.perform(post("/api/auth/register")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","password":"StrongPass123!"}
								""".formatted(email)))
				.andExpect(status().isAccepted())
				.andExpect(jsonPath("$.accessToken").doesNotExist())
				.andExpect(jsonPath("$.user.emailVerified").value(false));

		AuthUser pendingUser = authUserRepository.findByEmailIgnoreCase(email).orElseThrow();
		assertFalse(pendingUser.isEmailVerified());
		mockMvc.perform(post("/api/auth/login")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","password":"StrongPass123!"}
								""".formatted(email)))
				.andExpect(status().isForbidden());

		AuthOtpTestSupport.verifyRegistration(mockMvc, outboxRepository, cryptoService, email);
		AuthUser verifiedUser = authUserRepository.findByEmailIgnoreCase(email).orElseThrow();
		assertTrue(verifiedUser.isEmailVerified());
		mockMvc.perform(post("/api/auth/login")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","password":"StrongPass123!"}
								""".formatted(email)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.accessToken").isNotEmpty());
	}
}
