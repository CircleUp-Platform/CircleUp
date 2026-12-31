package com.circleup.auth.service;

import com.circleup.auth.model.AccountType;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.EmailVerificationOtp;
import com.circleup.auth.model.PlatformRole;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.EmailVerificationOtpRepository;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PostOtpProfileSyncTest {

	private static final Instant FIXED_NOW = Instant.parse("2026-12-30T10:00:00Z");
	private static final Clock FIXED_CLOCK = Clock.fixed(FIXED_NOW, ZoneOffset.UTC);

	private AuthUser createPendingUser(UUID userId, String email, AccountType accountType) {
		AuthUser user = new AuthUser(email, "$2a$10$hash", PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(user, "id", userId);
		user.setEmailVerified(false);
		user.setEnabled(false);
		user.setAccountType(accountType);
		return user;
	}

	@Test
	void verifyOtpTriggersProfileSyncWithAuthoritativeAccountType() {
		AuthUserRepository userRepo = mock(AuthUserRepository.class);
		EmailVerificationOtpRepository otpRepo = mock(EmailVerificationOtpRepository.class);
		EmailOutboxService outbox = mock(EmailOutboxService.class);
		UserProfileSyncClient syncClient = mock(UserProfileSyncClient.class);

		UUID userId = UUID.randomUUID();
		AuthUser user = createPendingUser(userId, "minor@circleup.test", AccountType.MINOR);
		String rawOtp = "654321";
		EmailVerificationOtp otp = new EmailVerificationOtp(
				user,
				EmailOtpService.hashOtp(userId, rawOtp),
				5,
				FIXED_NOW.plus(Duration.ofMinutes(10)),
				FIXED_NOW
		);

		when(userRepo.findByEmailIgnoreCase("minor@circleup.test")).thenReturn(Optional.of(user));
		when(otpRepo.findLatestByUserIdForUpdate(eq(userId), any(Pageable.class))).thenReturn(List.of(otp));
		when(syncClient.syncVerifiedProfile(userId, "minor@circleup.test", null, AccountType.MINOR)).thenReturn(true);

		EmailOtpService service = new EmailOtpService(
				userRepo, otpRepo, outbox, Duration.ofMinutes(10), 5, Duration.ofSeconds(60), 5, FIXED_CLOCK
		);
		service.setUserProfileSyncClient(syncClient);

		service.verifyOtp("minor@circleup.test", rawOtp);

		assertTrue(user.isEmailVerified());
		assertTrue(user.isEnabled());
		verify(syncClient).syncVerifiedProfile(userId, "minor@circleup.test", null, AccountType.MINOR);
	}

	@Test
	void verifyOtpSucceedsEvenWhenUserServiceSyncFails() {
		AuthUserRepository userRepo = mock(AuthUserRepository.class);
		EmailVerificationOtpRepository otpRepo = mock(EmailVerificationOtpRepository.class);
		EmailOutboxService outbox = mock(EmailOutboxService.class);
		UserProfileSyncClient syncClient = mock(UserProfileSyncClient.class);

		UUID userId = UUID.randomUUID();
		AuthUser user = createPendingUser(userId, "major@circleup.test", AccountType.MAJOR);
		String rawOtp = "112233";
		EmailVerificationOtp otp = new EmailVerificationOtp(
				user,
				EmailOtpService.hashOtp(userId, rawOtp),
				5,
				FIXED_NOW.plus(Duration.ofMinutes(10)),
				FIXED_NOW
		);

		when(userRepo.findByEmailIgnoreCase("major@circleup.test")).thenReturn(Optional.of(user));
		when(otpRepo.findLatestByUserIdForUpdate(eq(userId), any(Pageable.class))).thenReturn(List.of(otp));
		when(syncClient.syncVerifiedProfile(userId, "major@circleup.test", null, AccountType.MAJOR))
				.thenThrow(new RuntimeException("User Service unavailable"));

		EmailOtpService service = new EmailOtpService(
				userRepo, otpRepo, outbox, Duration.ofMinutes(10), 5, Duration.ofSeconds(60), 5, FIXED_CLOCK
		);
		service.setUserProfileSyncClient(syncClient);

		assertDoesNotThrow(() -> service.verifyOtp("major@circleup.test", rawOtp));
		assertTrue(user.isEmailVerified());
		assertTrue(user.isEnabled());
	}
}
