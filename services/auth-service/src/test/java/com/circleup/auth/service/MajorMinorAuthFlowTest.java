package com.circleup.auth.service;

import com.circleup.auth.config.JwtProperties;
import com.circleup.auth.dto.AuthResponse;
import com.circleup.auth.dto.LoginRequest;
import com.circleup.auth.dto.RegisterRequest;
import com.circleup.auth.exception.AccountDisabledException;
import com.circleup.auth.model.AccountType;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.PlatformRole;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MajorMinorAuthFlowTest {

	private AuthUserRepository userRepo;
	private PasswordEncoder passwordEncoder;
	private JwtService jwtService;
	private JwtProperties jwtProperties;
	private EmailOtpService emailOtpService;
	private AuthService authService;

	@BeforeEach
	void setUp() {
		userRepo = mock(AuthUserRepository.class);
		passwordEncoder = new BCryptPasswordEncoder(4);
		jwtService = mock(JwtService.class);
		jwtProperties = new JwtProperties();
		jwtProperties.setAccessTokenExpiration(Duration.ofMinutes(15));
		emailOtpService = mock(EmailOtpService.class);

		when(jwtService.generateAccessToken(any(), any(), any(Long.class))).thenReturn("jwt-token");
		when(userRepo.existsByEmailIgnoreCase(any())).thenReturn(false);
		when(userRepo.saveAndFlush(any(AuthUser.class))).thenAnswer(inv -> {
			AuthUser u = inv.getArgument(0);
			if (u.getId() == null) {
				ReflectionTestUtils.setField(u, "id", UUID.randomUUID());
			}
			return u;
		});

		authService = new AuthService(
				userRepo,
				passwordEncoder,
				jwtService,
				jwtProperties,
				new com.circleup.auth.security.LoginAttemptTracker() {
					@Override public void assertNotBlocked(String ip, String email) {}
					@Override public void recordFailure(String ip, String email) {}
					@Override public void recordSuccess(String ip, String email) {}
				},
				null,
				null,
				null,
				null,
				null,
				null,
				emailOtpService
		);
	}

	@Test
	void registersMinorAndMajorWithPendingOtpAndNoSession() {
		LocalDate today = LocalDate.now(ZoneOffset.UTC);

		AuthResponse minorResp = authService.register(new RegisterRequest(
				"minor@circleup.test", "StrongPass123!", "Minor User", today.minusYears(16)
		));
		assertNull(minorResp.accessToken());
		assertNull(minorResp.guardianConsentStatus());
		assertEquals(AccountType.MINOR, minorResp.user().accountType());
		assertFalse(minorResp.user().emailVerified());
		verify(emailOtpService).issueAfterRegistration(any(AuthUser.class));

		AuthResponse majorResp = authService.register(new RegisterRequest(
				"major@circleup.test", "StrongPass123!", "Major User", today.minusYears(18)
		));
		assertNull(majorResp.accessToken());
		assertEquals(AccountType.MAJOR, majorResp.user().accountType());
		assertFalse(majorResp.user().emailVerified());
	}

	@Test
	void blocksLoginBeforeVerificationAndAllowsVerifiedMinorAndMajor() {
		LocalDate today = LocalDate.now(ZoneOffset.UTC);
		AuthUser minor = new AuthUser("minor@circleup.test", passwordEncoder.encode("StrongPass123!"), PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(minor, "id", UUID.randomUUID());
		minor.setDateOfBirth(today.minusYears(16));
		minor.setAccountType(AccountType.MINOR);
		minor.setMinor(true);
		minor.setGuardianConsentStatus("PENDING"); // Legacy field must NOT block new login flow
		minor.setEmailVerified(false);
		minor.setEnabled(true);

		when(userRepo.findByEmailIgnoreCase("minor@circleup.test")).thenReturn(Optional.of(minor));

		// Before OTP verification -> blocked
		assertThrows(AccountDisabledException.class,
				() -> authService.login(new LoginRequest("minor@circleup.test", "StrongPass123!")));

		// After OTP verification -> allowed even with legacy guardian_consent_status='PENDING'
		minor.setEmailVerified(true);
		AuthResponse loginResp = authService.login(new LoginRequest("minor@circleup.test", "StrongPass123!"));
		assertNotNull(loginResp.accessToken());
		assertEquals(AccountType.MINOR, loginResp.user().accountType());
		assertTrue(loginResp.user().emailVerified());

		// When user turns 18 -> automatically classified MAJOR on login
		minor.setDateOfBirth(today.minusYears(18));
		AuthResponse turned18 = authService.login(new LoginRequest("minor@circleup.test", "StrongPass123!"));
		assertEquals(AccountType.MAJOR, turned18.user().accountType());
	}
}
