package com.circleup.auth.service;

import com.circleup.auth.client.NotificationEventPublisher;
import com.circleup.auth.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.auth.config.JwtProperties;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import org.springframework.beans.factory.ObjectProvider;
import com.circleup.auth.dto.AuthResponse;
import com.circleup.auth.dto.ChangePasswordRequest;
import com.circleup.auth.dto.LoginRequest;
import com.circleup.auth.dto.PlatformRuleDtos.ResolvedRuleResponse;
import com.circleup.auth.dto.RegisterRequest;
import com.circleup.auth.exception.AccountDisabledException;
import com.circleup.auth.exception.AdminOperationNotAllowedException;
import com.circleup.auth.exception.DuplicateEmailException;
import com.circleup.auth.exception.InvalidCredentialsException;
import com.circleup.auth.exception.InvalidPasswordChangeException;
import com.circleup.auth.exception.InvalidRefreshTokenException;
import com.circleup.auth.model.AccountType;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.PlatformRole;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.security.AccessTokenVersionStore;
import com.circleup.auth.security.JwtService;
import com.circleup.auth.security.LoginAttemptTracker;
import com.circleup.auth.security.RefreshTokenStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDate;
import java.time.Period;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Core authentication business logic for user registration and credential login.
 */
@Service
public class AuthService {

	private static final Logger log = LoggerFactory.getLogger(AuthService.class);
	private static final String INVALID_CREDENTIALS_MESSAGE = "Invalid email or password.";
	private static final LoginAttemptTracker NO_OP_ATTEMPT_TRACKER = new LoginAttemptTracker() {
		@Override
		public void assertNotBlocked(String clientIp, String normalizedEmail) {
		}

		@Override
		public void recordFailure(String clientIp, String normalizedEmail) {
		}

		@Override
		public void recordSuccess(String clientIp, String normalizedEmail) {
		}
	};

	private final AuthUserRepository authUserRepository;
	private final PasswordEncoder passwordEncoder;
	private final JwtService jwtService;
	private final JwtProperties jwtProperties;
	private final LoginAttemptTracker loginAttemptTracker;
	private final RefreshTokenStore refreshTokenStore;
	private final EmailVerificationService emailVerificationService;
	private final AccessTokenVersionStore tokenVersionStore;
	private final NotificationEventPublisher notificationPublisher;
	private final PlatformRuleService platformRuleService;
	private final GuardianConsentService guardianConsentService;
	private final EmailOtpService emailOtpService;

	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties
	) {
		this(
				authUserRepository,
				passwordEncoder,
				jwtService,
				jwtProperties,
				NO_OP_ATTEMPT_TRACKER,
				null,
				null,
				null
		);
	}

	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties,
			LoginAttemptTracker loginAttemptTracker
	) {
		this(
				authUserRepository,
				passwordEncoder,
				jwtService,
				jwtProperties,
				loginAttemptTracker,
				null,
				null,
				null
		);
	}

	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties,
			LoginAttemptTracker loginAttemptTracker,
			RefreshTokenStore refreshTokenStore
	) {
		this(
				authUserRepository,
				passwordEncoder,
				jwtService,
				jwtProperties,
				loginAttemptTracker,
				refreshTokenStore,
				null,
				null
		);
	}

	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties,
			LoginAttemptTracker loginAttemptTracker,
			RefreshTokenStore refreshTokenStore,
			EmailVerificationService emailVerificationService
	) {
		this(
				authUserRepository,
				passwordEncoder,
				jwtService,
				jwtProperties,
				loginAttemptTracker,
				refreshTokenStore,
				emailVerificationService,
				null
		);
	}

	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties,
			LoginAttemptTracker loginAttemptTracker,
			RefreshTokenStore refreshTokenStore,
			EmailVerificationService emailVerificationService,
			AccessTokenVersionStore tokenVersionStore
	) {
		this(
				authUserRepository,
				passwordEncoder,
				jwtService,
				jwtProperties,
				loginAttemptTracker,
				refreshTokenStore,
				emailVerificationService,
				tokenVersionStore,
				(NotificationEventPublisher) null
		);
	}

	@Autowired
	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties,
			LoginAttemptTracker loginAttemptTracker,
			RefreshTokenStore refreshTokenStore,
			EmailVerificationService emailVerificationService,
			AccessTokenVersionStore tokenVersionStore,
			ObjectProvider<NotificationEventPublisher> notificationPublisherProvider,
			ObjectProvider<PlatformRuleService> platformRuleServiceProvider,
			ObjectProvider<GuardianConsentService> guardianConsentServiceProvider,
			ObjectProvider<EmailOtpService> emailOtpServiceProvider
	) {
		this(
				authUserRepository,
				passwordEncoder,
				jwtService,
				jwtProperties,
				loginAttemptTracker,
				refreshTokenStore,
				emailVerificationService,
				tokenVersionStore,
				notificationPublisherProvider != null ? notificationPublisherProvider.getIfAvailable() : null,
				platformRuleServiceProvider != null ? platformRuleServiceProvider.getIfAvailable() : null,
				guardianConsentServiceProvider != null ? guardianConsentServiceProvider.getIfAvailable() : null,
				emailOtpServiceProvider != null ? emailOtpServiceProvider.getIfAvailable() : null
		);
	}

	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties,
			LoginAttemptTracker loginAttemptTracker,
			RefreshTokenStore refreshTokenStore,
			EmailVerificationService emailVerificationService,
			AccessTokenVersionStore tokenVersionStore,
			NotificationEventPublisher notificationPublisher
	) {
		this(
				authUserRepository,
				passwordEncoder,
				jwtService,
				jwtProperties,
				loginAttemptTracker,
				refreshTokenStore,
				emailVerificationService,
				tokenVersionStore,
				notificationPublisher,
				null
		);
	}

	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties,
			LoginAttemptTracker loginAttemptTracker,
			RefreshTokenStore refreshTokenStore,
			EmailVerificationService emailVerificationService,
			AccessTokenVersionStore tokenVersionStore,
			NotificationEventPublisher notificationPublisher,
			PlatformRuleService platformRuleService
	) {
		this(
				authUserRepository,
				passwordEncoder,
				jwtService,
				jwtProperties,
				loginAttemptTracker,
				refreshTokenStore,
				emailVerificationService,
				tokenVersionStore,
				notificationPublisher,
				platformRuleService,
				null
		);
	}

	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties,
			LoginAttemptTracker loginAttemptTracker,
			RefreshTokenStore refreshTokenStore,
			EmailVerificationService emailVerificationService,
			AccessTokenVersionStore tokenVersionStore,
			NotificationEventPublisher notificationPublisher,
			PlatformRuleService platformRuleService,
			GuardianConsentService guardianConsentService
	) {
		this(
				authUserRepository,
				passwordEncoder,
				jwtService,
				jwtProperties,
				loginAttemptTracker,
				refreshTokenStore,
				emailVerificationService,
				tokenVersionStore,
				notificationPublisher,
				platformRuleService,
				guardianConsentService,
				null
		);
	}

	public AuthService(
			AuthUserRepository authUserRepository,
			PasswordEncoder passwordEncoder,
			JwtService jwtService,
			JwtProperties jwtProperties,
			LoginAttemptTracker loginAttemptTracker,
			RefreshTokenStore refreshTokenStore,
			EmailVerificationService emailVerificationService,
			AccessTokenVersionStore tokenVersionStore,
			NotificationEventPublisher notificationPublisher,
			PlatformRuleService platformRuleService,
			GuardianConsentService guardianConsentService,
			EmailOtpService emailOtpService
	) {
		this.authUserRepository = authUserRepository;
		this.passwordEncoder = passwordEncoder;
		this.jwtService = jwtService;
		this.jwtProperties = jwtProperties;
		this.loginAttemptTracker = loginAttemptTracker;
		this.refreshTokenStore = refreshTokenStore;
		this.emailVerificationService = emailVerificationService;
		this.tokenVersionStore = tokenVersionStore;
		this.notificationPublisher = notificationPublisher;
		this.platformRuleService = platformRuleService;
		this.guardianConsentService = guardianConsentService;
		this.emailOtpService = emailOtpService;
	}

	/**
	 * Registers a new member account with a normalized email and BCrypt password hash.
	 */
	@Transactional
	public AuthResponse register(RegisterRequest request) {
		if (platformRuleService != null
				&& !platformRuleService.evaluateBoolean("feature.registration.enabled", null, null, true)) {
			throw new AdminOperationNotAllowedException("New user registration is currently disabled by platform policy.");
		}
		enforceRegistrationAgeRules(request.dateOfBirth());

		String normalizedEmail = normalizeEmail(request.email());
		if (authUserRepository.existsByEmailIgnoreCase(normalizedEmail)) {
			throw new DuplicateEmailException("An account with this email already exists.");
		}

		String passwordHash = passwordEncoder.encode(request.password());
		AuthUser user = new AuthUser(normalizedEmail, passwordHash, PlatformRole.ROLE_USER);

		LocalDate dob = request.dateOfBirth();
		AccountType accountType = null;
		boolean isMinor = false;
		if (dob != null) {
			accountType = AccountAgeClassifier.classify(dob);
			user.setDateOfBirth(dob);
			user.setAccountType(accountType);
			isMinor = accountType == AccountType.MINOR;
		}

		// Major/Minor + Email OTP flow: replaces active guardian-consent blocking when EmailOtpService is wired.
		if (emailOtpService != null) {
			if (isMinor) {
				user.setMinor(true);
			}
			user.setEmailVerified(false);
			user.setEnabled(true);

			AuthUser savedUser;
			try {
				savedUser = authUserRepository.saveAndFlush(user);
			} catch (DataIntegrityViolationException ex) {
				throw new DuplicateEmailException("An account with this email already exists.");
			}

			emailOtpService.issueAfterRegistration(savedUser);
			return AuthResponse.pendingEmailVerification(
					new AuthResponse.UserSummary(
							savedUser.getId(),
							savedUser.getEmail(),
							List.of(savedUser.getRole().name()),
							savedUser.getAccountType(),
							false
					),
					"Account created. Please verify your email address using the 6-digit code sent to your inbox."
			);
		}

		boolean requireGuardianConsent = isMinor && (platformRuleService == null
				|| platformRuleService.evaluateBoolean("user.minor.guardian_consent.required", null, null, true));

		if (isMinor) {
			user.setMinor(true);
		}
		if (requireGuardianConsent) {
			user.setEnabled(false);
			user.setGuardianConsentStatus("PENDING");
		}

		AuthUser savedUser;
		try {
			savedUser = authUserRepository.saveAndFlush(user);
		} catch (DataIntegrityViolationException ex) {
			throw new DuplicateEmailException("An account with this email already exists.");
		}

		if (requireGuardianConsent) {
			if (guardianConsentService == null) {
				throw new AdminOperationNotAllowedException(
						"Guardian consent verification is required for users under 18, but is currently unavailable."
				);
			}
			guardianConsentService.createPendingConsentForNewUser(
					savedUser.getId(),
					savedUser.getEmail(),
					request.guardianEmail(),
					request.guardianRelationship()
			);
			return AuthResponse.pendingGuardianConsent(
					new AuthResponse.UserSummary(savedUser.getId(), savedUser.getEmail(), List.of(savedUser.getRole().name())),
					"Account created in restricted mode. Verifiable guardian consent is required before activation."
			);
		}

		if (emailVerificationService != null) {
			emailVerificationService.issueAfterRegistration(savedUser);
		}

		return buildAuthResponse(savedUser);
	}

	/**
	 * Authenticates an existing user by email and BCrypt password and issues a JWT access token.
	 */
	@Transactional(readOnly = true)
	public AuthResponse login(LoginRequest request) {
		return login(request, "local");
	}

	/**
	 * Authenticates an existing user with per-client brute-force protection and issues a JWT access token.
	 */
	@Transactional(readOnly = true)
	public AuthResponse login(LoginRequest request, String clientIp) {
		String normalizedEmail = normalizeEmail(request.email());
		loginAttemptTracker.assertNotBlocked(clientIp, normalizedEmail);

		AuthUser user = authUserRepository.findByEmailIgnoreCase(normalizedEmail).orElse(null);
		if (user == null || !passwordEncoder.matches(request.password(), user.getPasswordHash())) {
			loginAttemptTracker.recordFailure(clientIp, normalizedEmail);
			throw new InvalidCredentialsException(INVALID_CREDENTIALS_MESSAGE);
		}

		// Verify password before checking account status to avoid leaking whether an account is disabled.
		if (emailOtpService != null) {
			if (!user.isEmailVerified()) {
				throw new AccountDisabledException("Please verify your email address before signing in.");
			}
		} else if (user.isMinor() && !"VERIFIED".equals(user.getGuardianConsentStatus()) && isGuardianConsentRequired()) {
			throw new AccountDisabledException("Guardian consent verification is required before this account can be used.");
		}
		if (!user.isEnabled()) {
			throw new AccountDisabledException("This account has been disabled.");
		}

		loginAttemptTracker.recordSuccess(clientIp, normalizedEmail);
		return buildAuthResponse(user);
	}

	/**
	 * Issues an opaque rotating refresh token for the given user ID when session persistence is enabled.
	 */
	public RefreshTokenStore.IssuedRefreshToken issueRefreshToken(UUID userId) {
		if (refreshTokenStore == null || userId == null) {
			return null;
		}
		return refreshTokenStore.issue(userId);
	}

	/**
	 * Rotates a refresh token, reloads the authoritative user record from PostgreSQL,
	 * and issues a fresh access token paired with the rotated refresh token.
	 */
	@Transactional(readOnly = true)
	public RefreshedSession refresh(String rawRefreshToken) {
		if (refreshTokenStore == null || rawRefreshToken == null || rawRefreshToken.isBlank()) {
			throw new InvalidRefreshTokenException("Refresh token is invalid or expired.");
		}

		RefreshTokenStore.RotationResult rotation = refreshTokenStore.rotate(rawRefreshToken);
		AuthUser user = authUserRepository.findById(rotation.userId()).orElse(null);
		if (user == null) {
			refreshTokenStore.revokeFamily(rotation.familyId());
			throw new InvalidRefreshTokenException("Refresh token is invalid or expired.");
		}
		if (emailOtpService != null) {
			if (!user.isEmailVerified()) {
				refreshTokenStore.revokeFamily(rotation.familyId());
				throw new AccountDisabledException("Please verify your email address before signing in.");
			}
		} else if (user.isMinor() && !"VERIFIED".equals(user.getGuardianConsentStatus()) && isGuardianConsentRequired()) {
			refreshTokenStore.revokeFamily(rotation.familyId());
			throw new AccountDisabledException("Guardian consent verification is required before this account can be used.");
		}
		if (!user.isEnabled()) {
			refreshTokenStore.revokeFamily(rotation.familyId());
			throw new AccountDisabledException("This account has been disabled.");
		}

		AuthResponse authResponse = buildAuthResponse(user);
		return new RefreshedSession(
				authResponse,
				rotation.nextRawToken(),
				rotation.remainingMaxAge()
		);
	}

	/**
	 * Changes the authenticated user's password after verifying the current password,
	 * persists the new BCrypt hash, and revokes all active refresh-token families for that user.
	 * If Redis revocation fails, the transactional database update is rolled back.
	 */
	@Transactional
	public void changePassword(UUID userId, ChangePasswordRequest request) {
		if (userId == null) {
			throw new InvalidCredentialsException("Authentication is required.");
		}

		AuthUser user = authUserRepository.findById(userId)
				.orElseThrow(() -> new InvalidCredentialsException("Authentication is required."));

		if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
			throw new InvalidCredentialsException("Current password is incorrect.");
		}

		if (!user.isEnabled()) {
			throw new AccountDisabledException("This account has been disabled.");
		}

		if (passwordEncoder.matches(request.newPassword(), user.getPasswordHash())) {
			throw new InvalidPasswordChangeException("New password must be different from the current password.");
		}

		user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
		user.incrementTokenVersion();
		authUserRepository.saveAndFlush(user);

		if (refreshTokenStore != null) {
			refreshTokenStore.revokeAllForUser(user.getId());
		}
		if (tokenVersionStore != null) {
			tokenVersionStore.syncUserVersion(user.getId(), user.getTokenVersion(), user.isEnabled());
		}
		// Security alert: always notify affected account owner post-commit (allowSelfNotification=true)
		if (notificationPublisher != null) {
			long eventEpochMs = java.time.Instant.now().toEpochMilli();
			notificationPublisher.publishAfterCommit(new NotificationPayload(
					user.getId().toString(),
					user.getId().toString(),
					NotificationType.AUTH_PASSWORD_CHANGED,
					"Password changed",
					"Your account password was changed. If this was not you, reset your password immediately.",
					NotificationReferenceType.AUTH,
					user.getId().toString(),
					null,
					"AUTH_PASSWORD_CHANGED:" + user.getId() + ":" + eventEpochMs,
					true
			));
		}
	}

	/**
	 * Revokes the entire session family associated with the supplied refresh token (idempotent).
	 */
	public void logout(String rawRefreshToken) {
		if (refreshTokenStore == null || rawRefreshToken == null || rawRefreshToken.isBlank()) {
			return;
		}
		refreshTokenStore.revokeByRawToken(rawRefreshToken);
	}

	public record RefreshedSession(
			AuthResponse authResponse,
			String nextRefreshToken,
			Duration refreshMaxAge
	) {
	}

	@Transactional(readOnly = true)
	public boolean isEmailVerified(UUID userId) {
		if (userId == null) {
			return false;
		}
		return authUserRepository.findById(userId)
				.map(AuthUser::isEmailVerified)
				.orElse(false);
	}

	private AuthResponse buildAuthResponse(AuthUser user) {
		List<String> roles = List.of(user.getRole().name());
		String accessToken = jwtService.generateAccessToken(user.getId().toString(), roles, user.getTokenVersion());
		long expiresInSeconds = jwtProperties.getAccessTokenExpiration().toSeconds();

		if (tokenVersionStore != null) {
			try {
				tokenVersionStore.syncUserVersion(user.getId(), user.getTokenVersion(), user.isEnabled());
			} catch (DataAccessException ex) {
				// Best-effort cache warm on issuance; protected endpoints still fail closed if Redis is down.
				log.debug("Skipped token-version cache warm ({})", ex.getClass().getSimpleName());
			}
		}

		AccountType effectiveAccountType = user.getDateOfBirth() != null
				? AccountAgeClassifier.classifyOrNull(user.getDateOfBirth())
				: user.getAccountType();

		return AuthResponse.bearer(
				accessToken,
				expiresInSeconds,
				new AuthResponse.UserSummary(user.getId(), user.getEmail(), roles, effectiveAccountType, user.isEmailVerified())
		);
	}

	private boolean isGuardianConsentRequired() {
		return platformRuleService == null
				|| platformRuleService.evaluateBoolean("user.minor.guardian_consent.required", null, null, true);
	}

	private void enforceRegistrationAgeRules(LocalDate dateOfBirth) {
		if (platformRuleService == null) {
			return;
		}
		ResolvedRuleResponse minRule = platformRuleService.resolveRule("user.registration.min_age", null, null);
		ResolvedRuleResponse maxRule = platformRuleService.resolveRule("user.registration.max_age", null, null);
		boolean minActive = minRule != null && minRule.matched() && minRule.value() != null;
		boolean maxActive = maxRule != null && maxRule.matched() && maxRule.value() != null;
		if (!minActive && !maxActive) {
			return;
		}
		if (dateOfBirth == null) {
			throw new AdminOperationNotAllowedException("Date of birth is required by platform age policy.");
		}
		LocalDate today = LocalDate.now(ZoneOffset.UTC);
		if (dateOfBirth.isAfter(today) || dateOfBirth.isBefore(today.minusYears(150))) {
			throw new AdminOperationNotAllowedException("Invalid date of birth.");
		}
		int age = Period.between(dateOfBirth, today).getYears();
		if (minActive) {
			int minAge = Integer.parseInt(minRule.value().trim());
			if (age < minAge) {
				throw new AdminOperationNotAllowedException("Registration requires a minimum age of " + minAge + ".");
			}
		}
		if (maxActive) {
			int maxAge = Integer.parseInt(maxRule.value().trim());
			if (age > maxAge) {
				throw new AdminOperationNotAllowedException("Registration is limited to a maximum age of " + maxAge + ".");
			}
		}
	}

	private String normalizeEmail(String email) {
		if (email == null) {
			throw new IllegalArgumentException("Email must not be null.");
		}
		return email.trim().toLowerCase(Locale.ROOT);
	}
}
