package com.circleup.auth.service;

import com.circleup.auth.exception.InvalidVerificationTokenException;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.EmailVerificationOtp;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.EmailVerificationOtpRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;

/**
 * Manages secure, expiring, single-use, SHA-256 hashed 6-digit email verification OTPs.
 * - Never stores or logs plaintext OTP codes.
 * - Enforces attempt limits, resend cooldown, and hourly resend caps.
 * - Uses uniform error messages to prevent email enumeration.
 */
@Service
public class EmailOtpService {

	private static final String INVALID_OTP_MESSAGE = "Invalid or expired verification code.";
	private static final int OTP_BOUND = 1_000_000;

	private final AuthUserRepository authUserRepository;
	private final EmailVerificationOtpRepository otpRepository;
	private final EmailOutboxService outboxService;
	private final Duration otpExpiration;
	private final int maxAttempts;
	private final Duration resendCooldown;
	private final int maxResendsPerHour;
	private final Clock clock;
	private final SecureRandom secureRandom = new SecureRandom();
	private UserProfileSyncClient userProfileSyncClient;

	@Autowired(required = false)
	public void setUserProfileSyncClient(UserProfileSyncClient userProfileSyncClient) {
		this.userProfileSyncClient = userProfileSyncClient;
	}

	@Autowired
	public EmailOtpService(
			AuthUserRepository authUserRepository,
			EmailVerificationOtpRepository otpRepository,
			EmailOutboxService outboxService,
			@Value("${circleup.email-otp.expiration:10m}") Duration otpExpiration,
			@Value("${circleup.email-otp.max-attempts:5}") int maxAttempts,
			@Value("${circleup.email-otp.resend-cooldown:60s}") Duration resendCooldown,
			@Value("${circleup.email-otp.max-resends-per-hour:5}") int maxResendsPerHour
	) {
		this(authUserRepository, otpRepository, outboxService, otpExpiration, maxAttempts, resendCooldown, maxResendsPerHour, Clock.systemUTC());
	}

	public EmailOtpService(
			AuthUserRepository authUserRepository,
			EmailVerificationOtpRepository otpRepository,
			EmailOutboxService outboxService,
			Duration otpExpiration,
			int maxAttempts,
			Duration resendCooldown,
			int maxResendsPerHour,
			Clock clock
	) {
		this.authUserRepository = Objects.requireNonNull(authUserRepository, "authUserRepository must not be null");
		this.otpRepository = Objects.requireNonNull(otpRepository, "otpRepository must not be null");
		this.outboxService = Objects.requireNonNull(outboxService, "outboxService must not be null");
		this.otpExpiration = Objects.requireNonNull(otpExpiration, "otpExpiration must not be null");
		this.maxAttempts = Math.max(1, maxAttempts);
		this.resendCooldown = Objects.requireNonNull(resendCooldown, "resendCooldown must not be null");
		this.maxResendsPerHour = Math.max(1, maxResendsPerHour);
		this.clock = Objects.requireNonNull(clock, "clock must not be null");
	}

	@Transactional
	public void issueAfterRegistration(AuthUser user) {
		if (user == null || user.isEmailVerified()) {
			return;
		}
		issueInternal(user, clock.instant());
	}

	/**
	 * Uniformly handles resend requests without leaking whether an account exists or is already verified.
	 * Silently enforces cooldown and hourly resend caps.
	 */
	@Transactional
	public void resendOtp(String rawEmail) {
		if (rawEmail == null || rawEmail.isBlank()) {
			return;
		}
		String normalized = normalizeEmail(rawEmail);
		AuthUser user = authUserRepository.findByEmailIgnoreCase(normalized).orElse(null);
		if (user == null || user.isEmailVerified()) {
			return;
		}

		Instant now = clock.instant();
		EmailVerificationOtp latest = otpRepository.findTopByUserIdOrderByCreatedAtDesc(user.getId()).orElse(null);
		if (latest != null && latest.getCreatedAt().plus(resendCooldown).isAfter(now)) {
			return;
		}

		long sentLastHour = otpRepository.countByUserIdAndCreatedAtAfter(user.getId(), now.minus(Duration.ofHours(1)));
		if (sentLastHour >= maxResendsPerHour) {
			return;
		}

		issueInternal(user, now);
	}

	/**
	 * Verifies a 6-digit email OTP using constant-time SHA-256 hash comparison.
	 * Enforces expiry, single-use, and maximum attempt count. Activates the account on success.
	 */
	@Transactional
	public void verifyOtp(String rawEmail, String rawOtp) {
		if (rawEmail == null || rawEmail.isBlank() || rawOtp == null || rawOtp.isBlank()) {
			throw new InvalidVerificationTokenException(INVALID_OTP_MESSAGE);
		}
		String normalizedEmail = normalizeEmail(rawEmail);
		String trimmedOtp = rawOtp.trim();

		AuthUser user = authUserRepository.findByEmailIgnoreCase(normalizedEmail)
				.orElseThrow(() -> new InvalidVerificationTokenException(INVALID_OTP_MESSAGE));
		if (user.isEmailVerified()) {
			throw new InvalidVerificationTokenException(INVALID_OTP_MESSAGE);
		}

		EmailVerificationOtp otp = otpRepository.findLatestByUserIdForUpdate(user.getId(), PageRequest.of(0, 1))
				.stream()
				.findFirst()
				.orElseThrow(() -> new InvalidVerificationTokenException(INVALID_OTP_MESSAGE));

		Instant now = clock.instant();
		if (otp.getConsumedAt() != null || otp.getInvalidatedAt() != null || !otp.getExpiresAt().isAfter(now)) {
			throw new InvalidVerificationTokenException(INVALID_OTP_MESSAGE);
		}
		if (otp.getAttemptCount() >= otp.getMaxAttempts()) {
			otp.markInvalidated(now);
			otpRepository.saveAndFlush(otp);
			throw new InvalidVerificationTokenException(INVALID_OTP_MESSAGE);
		}

		String expectedHash = otp.getOtpHash();
		String candidateHash = hashOtp(user.getId(), trimmedOtp);
		boolean matches = MessageDigest.isEqual(
				expectedHash.getBytes(StandardCharsets.UTF_8),
				candidateHash.getBytes(StandardCharsets.UTF_8)
		);

		if (!matches) {
			otp.incrementAttemptCount();
			if (otp.getAttemptCount() >= otp.getMaxAttempts()) {
				otp.markInvalidated(now);
			}
			otpRepository.saveAndFlush(otp);
			throw new InvalidVerificationTokenException(INVALID_OTP_MESSAGE);
		}

		otp.markConsumed(now);
		otpRepository.saveAndFlush(otp);

		user.setEmailVerified(true);
		user.setEnabled(true);
		authUserRepository.saveAndFlush(user);

		scheduleVerifiedProfileSync(user);
	}

	private void scheduleVerifiedProfileSync(AuthUser user) {
		if (userProfileSyncClient == null || user.getId() == null || user.getEmail() == null) {
			return;
		}
		Runnable syncTask = () -> {
			try {
				userProfileSyncClient.syncVerifiedProfile(
						user.getId(),
						user.getEmail(),
						null,
						user.getAccountType()
				);
			} catch (RuntimeException ignored) {
				// Best-effort post-OTP sync must never fail verification; login retries idempotently.
			}
		};
		if (TransactionSynchronizationManager.isSynchronizationActive()) {
			TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
				@Override
				public void afterCommit() {
					syncTask.run();
				}
			});
		} else {
			syncTask.run();
		}
	}

	private void issueInternal(AuthUser user, Instant now) {
		otpRepository.invalidateActiveOtpsForUser(user.getId(), now);

		String rawOtp = generateSixDigitOtp();
		String otpHash = hashOtp(user.getId(), rawOtp);
		Instant expiresAt = now.plus(otpExpiration);

		EmailVerificationOtp entity = new EmailVerificationOtp(user, otpHash, maxAttempts, expiresAt, now);
		otpRepository.saveAndFlush(entity);

		outboxService.enqueueVerificationOtpEmail(user.getEmail(), rawOtp, expiresAt);
	}

	private String generateSixDigitOtp() {
		int code = secureRandom.nextInt(OTP_BOUND);
		return String.format("%06d", code);
	}

	public static String hashOtp(UUID userId, String otp) {
		String input = userId + ":" + otp;
		try {
			MessageDigest digest = MessageDigest.getInstance("SHA-256");
			return HexFormat.of().formatHex(digest.digest(input.getBytes(StandardCharsets.UTF_8)));
		} catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException("SHA-256 algorithm unavailable.", ex);
		}
	}

	private static String normalizeEmail(String email) {
		return email.trim().toLowerCase(Locale.ROOT);
	}
}
