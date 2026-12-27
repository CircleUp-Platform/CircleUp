package com.circleup.auth.service;

import com.circleup.auth.dto.GuardianConsentDtos.GuardianConsentAuditResponse;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianConsentResponse;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianConsentSummaryResponse;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianTokenInspectResponse;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianTokenRespondResponse;
import com.circleup.auth.dto.GuardianConsentDtos.UserEligibilityResponse;
import com.circleup.auth.exception.InvalidAdminRequestException;
import com.circleup.auth.exception.RuleConflictException;
import com.circleup.auth.exception.RuleNotFoundException;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.GuardianConsent;
import com.circleup.auth.model.GuardianConsentAction;
import com.circleup.auth.model.GuardianConsentAuditLog;
import com.circleup.auth.model.GuardianConsentStatus;
import com.circleup.auth.model.GuardianConsentToken;
import com.circleup.auth.model.GuardianRelationship;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.GuardianConsentAuditLogRepository;
import com.circleup.auth.repository.GuardianConsentRepository;
import com.circleup.auth.repository.GuardianConsentTokenRepository;
import com.circleup.auth.security.AccessTokenVersionStore;
import com.circleup.auth.security.RefreshTokenStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.Period;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Manages privacy-minimized guardian consent records and minor-account activation rules.
 *
 * Security & compliance notes:
 * - Never fakes external identity verification; new requests remain PENDING until
 *   backed by a non-blank verification evidence reference.
 * - Stores SHA-256 hash + masked contact only; never logs raw guardian email or minor DOB.
 * - Revoking or rejecting consent immediately disables the account and increments token_version.
 */
@Service
public class GuardianConsentService {

	private static final Logger log = LoggerFactory.getLogger(GuardianConsentService.class);
	private static final Duration CONSENT_EXPIRY = Duration.ofDays(30);
	private static final Duration TOKEN_EXPIRY = Duration.ofHours(24);
	private static final Duration RESEND_COOLDOWN = Duration.ofSeconds(60);
	private static final int MAX_EMAIL_SENDS = 5;
	private static final int TOKEN_BYTES = 32;
	private static final String CONSENT_NOTICE =
			"By confirming, you confirm control of this email address and awareness of a minor account registration on CircleUp. "
					+ "Email confirmation alone does NOT activate the account or verify legal guardianship; further verification is required.";

	private final GuardianConsentRepository consentRepository;
	private final GuardianConsentAuditLogRepository auditLogRepository;
	private final AuthUserRepository authUserRepository;
	private final AccessTokenVersionStore tokenVersionStore;
	private final RefreshTokenStore refreshTokenStore;
	private final GuardianConsentTokenRepository tokenRepository;
	private final GuardianConsentEmailSender emailSender;
	private final GuardianIdentityVerificationProvider identityProvider;
	private final EmailOutboxService outboxService;
	private final SecureRandom secureRandom = new SecureRandom();

	public GuardianConsentService(
			GuardianConsentRepository consentRepository,
			GuardianConsentAuditLogRepository auditLogRepository,
			AuthUserRepository authUserRepository,
			AccessTokenVersionStore tokenVersionStore,
			RefreshTokenStore refreshTokenStore
	) {
		this(consentRepository, auditLogRepository, authUserRepository, tokenVersionStore, refreshTokenStore, null, null, null, null);
	}

	public GuardianConsentService(
			GuardianConsentRepository consentRepository,
			GuardianConsentAuditLogRepository auditLogRepository,
			AuthUserRepository authUserRepository,
			AccessTokenVersionStore tokenVersionStore,
			RefreshTokenStore refreshTokenStore,
			GuardianConsentTokenRepository tokenRepository,
			GuardianConsentEmailSender emailSender,
			GuardianIdentityVerificationProvider identityProvider
	) {
		this(consentRepository, auditLogRepository, authUserRepository, tokenVersionStore, refreshTokenStore, tokenRepository, emailSender, identityProvider, null);
	}

	@Autowired
	public GuardianConsentService(
			GuardianConsentRepository consentRepository,
			GuardianConsentAuditLogRepository auditLogRepository,
			AuthUserRepository authUserRepository,
			@Autowired(required = false) AccessTokenVersionStore tokenVersionStore,
			@Autowired(required = false) RefreshTokenStore refreshTokenStore,
			@Autowired(required = false) GuardianConsentTokenRepository tokenRepository,
			@Autowired(required = false) GuardianConsentEmailSender emailSender,
			@Autowired(required = false) GuardianIdentityVerificationProvider identityProvider,
			@Autowired(required = false) EmailOutboxService outboxService
	) {
		this.consentRepository = consentRepository;
		this.auditLogRepository = auditLogRepository;
		this.authUserRepository = authUserRepository;
		this.tokenVersionStore = tokenVersionStore;
		this.refreshTokenStore = refreshTokenStore;
		this.tokenRepository = tokenRepository;
		this.emailSender = emailSender;
		this.identityProvider = identityProvider;
		this.outboxService = outboxService;
	}

	@Transactional
	public GuardianConsent createPendingConsent(
			UUID minorUserId,
			String minorEmail,
			String guardianEmail,
			String relationshipRaw
	) {
		return createPendingConsentInternal(minorUserId, minorEmail, guardianEmail, relationshipRaw, false);
	}

	/**
	 * Optimized registration path for a brand-new minor user UUID.
	 * Skips impossible pre-existence lookups and batches INSERTs without intermediate flushes.
	 */
	@Transactional
	public GuardianConsent createPendingConsentForNewUser(
			UUID minorUserId,
			String minorEmail,
			String guardianEmail,
			String relationshipRaw
	) {
		return createPendingConsentInternal(minorUserId, minorEmail, guardianEmail, relationshipRaw, true);
	}

	private GuardianConsent createPendingConsentInternal(
			UUID minorUserId,
			String minorEmail,
			String guardianEmail,
			String relationshipRaw,
			boolean brandNewUser
	) {
		if (guardianEmail == null || guardianEmail.isBlank()) {
			throw new InvalidAdminRequestException("A valid guardian email is required for users under 18.");
		}
		String normalizedGuardian = guardianEmail.trim().toLowerCase(Locale.ROOT);
		if (!normalizedGuardian.contains("@") || !normalizedGuardian.contains(".")) {
			throw new InvalidAdminRequestException("Guardian email must be a valid email address.");
		}
		if (minorEmail != null && normalizedGuardian.equals(minorEmail.trim().toLowerCase(Locale.ROOT))) {
			throw new InvalidAdminRequestException("Guardian email must be different from the minor account email.");
		}

		GuardianRelationship relationship = parseRelationship(relationshipRaw);

		if (!brandNewUser && consentRepository.findByMinorUserId(minorUserId).isPresent()) {
			throw new RuleConflictException("A guardian consent record already exists for this minor account.");
		}

		Instant now = Instant.now();
		GuardianConsent consent = new GuardianConsent(
				UUID.randomUUID(),
				minorUserId,
				sha256Hex(normalizedGuardian),
				maskEmail(normalizedGuardian),
				relationship,
				GuardianConsentStatus.PENDING,
				GuardianConsent.METHOD_PENDING_EXTERNAL,
				GuardianConsent.DEFAULT_POLICY_VERSION,
				now.plus(CONSENT_EXPIRY),
				now
		);
		if (tokenRepository != null) {
			consent.recordEmailDispatched(now);
		}
		GuardianConsent saved = brandNewUser
				? consentRepository.save(consent)
				: consentRepository.saveAndFlush(consent);
		recordAudit(saved, GuardianConsentAction.REQUESTED, null, GuardianConsentStatus.PENDING,
				minorUserId, "Pending guardian email confirmation and legal verification.", now);
		if (tokenRepository != null) {
			issueConfirmationTokenAndSend(saved, normalizedGuardian, now, !brandNewUser);
		}
		log.info("Created PENDING guardian consent id={} minorUserId={} policy={}",
				saved.getId(), minorUserId, saved.getPolicyVersion());
		return saved;
	}

	@Transactional(readOnly = true)
	public GuardianTokenInspectResponse inspectConfirmationToken(String rawToken) {
		if (tokenRepository == null || rawToken == null || rawToken.isBlank()) {
			return new GuardianTokenInspectResponse(false, "INVALID", null, null, null, "This confirmation link is invalid.");
		}
		String tokenHash = sha256Hex(rawToken.trim());
		GuardianConsentToken token = tokenRepository.findByTokenHash(tokenHash).orElse(null);
		if (token == null) {
			return new GuardianTokenInspectResponse(false, "INVALID", null, null, null, "This confirmation link is invalid.");
		}
		Instant now = Instant.now();
		if (token.getUsedAt() != null) {
			return new GuardianTokenInspectResponse(false, "USED", null, null, token.getExpiresAt(), "This confirmation link has already been used.");
		}
		if (token.getRevokedAt() != null) {
			return new GuardianTokenInspectResponse(false, "REVOKED", null, null, token.getExpiresAt(), "This confirmation link is no longer valid.");
		}
		if (!token.getExpiresAt().isAfter(now)) {
			return new GuardianTokenInspectResponse(false, "EXPIRED", null, null, token.getExpiresAt(), "This confirmation link has expired.");
		}
		GuardianConsent consent = consentRepository.findById(token.getConsentId()).orElse(null);
		if (consent == null || consent.getStatus() != GuardianConsentStatus.PENDING
				|| !consent.getMinorUserId().equals(token.getMinorUserId())) {
			return new GuardianTokenInspectResponse(false, "INVALID", null, null, null, "This consent request is no longer pending.");
		}
		return new GuardianTokenInspectResponse(
				true,
				"PENDING",
				consent.getGuardianRelationship().name(),
				consent.getPolicyVersion(),
				token.getExpiresAt(),
				CONSENT_NOTICE
		);
	}

	/**
	 * Atomically consumes a single-use guardian confirmation token.
	 * CONFIRM proves email inbox access ONLY: consent stays PENDING until legal guardian
	 * verification completes with evidence. DECLINE rejects consent and disables the minor.
	 */
	@Transactional
	public GuardianTokenRespondResponse respondToConfirmationToken(String rawToken, String decisionRaw) {
		if (tokenRepository == null || rawToken == null || rawToken.isBlank()) {
			throw new InvalidAdminRequestException("Confirmation token is invalid or expired.");
		}
		String decision = decisionRaw != null ? decisionRaw.trim().toUpperCase(Locale.ROOT) : "";
		if (!"CONFIRM".equals(decision) && !"DECLINE".equals(decision)) {
			throw new InvalidAdminRequestException("Decision must be CONFIRM or DECLINE.");
		}

		String tokenHash = sha256Hex(rawToken.trim());
		GuardianConsentToken token = tokenRepository.findByTokenHash(tokenHash)
				.orElseThrow(() -> new InvalidAdminRequestException("Confirmation token is invalid or expired."));

		Instant now = Instant.now();
		if (!token.isUsable(now)) {
			throw new RuleConflictException("Confirmation token is expired, already used, or revoked.");
		}

		GuardianConsent consent = requireConsent(token.getConsentId());
		if (!consent.getMinorUserId().equals(token.getMinorUserId())) {
			throw new RuleConflictException("Confirmation token does not match the linked minor consent record.");
		}
		if (consent.getStatus() != GuardianConsentStatus.PENDING) {
			throw new RuleConflictException("This guardian consent request is no longer pending.");
		}

		String actionTaken = "CONFIRM".equals(decision) ? "CONFIRMED" : "DECLINED";
		int consumed = tokenRepository.consumeAtomically(token.getId(), actionTaken, now);
		if (consumed != 1) {
			throw new RuleConflictException("Confirmation token has already been used or expired.");
		}

		if ("CONFIRM".equals(decision)) {
			consent.markContactConfirmed(now);
			if (identityProvider != null && identityProvider.isConfigured()) {
				identityProvider.initiateVerification(consent.getId(), consent.getMinorUserId());
			}
			consentRepository.saveAndFlush(consent);
			recordAudit(consent, GuardianConsentAction.REQUESTED, GuardianConsentStatus.PENDING, GuardianConsentStatus.PENDING,
					null, "Guardian confirmed email inbox access; awaiting legal guardian verification.", now);
			log.info("Guardian email confirmed (still awaiting legal verification) consentId={}", consent.getId());
			return new GuardianTokenRespondResponse(
					consent.getStatus().name(),
					consent.getContactConfirmationStatus(),
					consent.getLegalVerificationStatus(),
					"Email address confirmed. The minor account remains restricted until legal guardian verification is completed."
			);
		}

		// DECLINE rejects the consent and ensures minor remains disabled with revoked sessions.
		GuardianConsentStatus prev = consent.getStatus();
		consent.markContactDeclined(now);
		consentRepository.saveAndFlush(consent);
		tokenRepository.revokeActiveForConsent(consent.getId(), now);
		restrictMinorAccount(consent.getMinorUserId(), GuardianConsentStatus.REJECTED);
		recordAudit(consent, GuardianConsentAction.REJECTED, prev, GuardianConsentStatus.REJECTED,
				null, "Guardian declined consent via confirmation link.", now);
		log.info("Guardian declined consent consentId={}", consent.getId());
		return new GuardianTokenRespondResponse(
				consent.getStatus().name(),
				consent.getContactConfirmationStatus(),
				consent.getLegalVerificationStatus(),
				"Consent request declined. The minor account remains restricted."
		);
	}

	/**
	 * Enumeration-safe resend: silently no-ops if account/guardian does not match a PENDING consent.
	 * Enforces 60-second cooldown and max 5 dispatches per consent record.
	 */
	@Transactional
	public void resendConfirmationEmail(String minorEmail, String guardianEmail) {
		if (tokenRepository == null || minorEmail == null || guardianEmail == null) {
			return;
		}
		String normMinor = minorEmail.trim().toLowerCase(Locale.ROOT);
		String normGuardian = guardianEmail.trim().toLowerCase(Locale.ROOT);
		AuthUser minor = authUserRepository.findByEmailIgnoreCase(normMinor).orElse(null);
		if (minor == null || !minor.isMinor()) {
			return;
		}
		GuardianConsent consent = consentRepository.findByMinorUserId(minor.getId()).orElse(null);
		if (consent == null || consent.getStatus() != GuardianConsentStatus.PENDING) {
			return;
		}
		if (!sha256Hex(normGuardian).equals(consent.getGuardianContactHash())) {
			return;
		}
		Instant now = Instant.now();
		if (consent.getEmailSendCount() >= MAX_EMAIL_SENDS) {
			log.info("Guardian confirmation resend suppressed (max sends reached) consentId={}", consent.getId());
			return;
		}
		if (consent.getLastEmailSentAt() != null
				&& Duration.between(consent.getLastEmailSentAt(), now).compareTo(RESEND_COOLDOWN) < 0) {
			log.info("Guardian confirmation resend suppressed (cooldown active) consentId={}", consent.getId());
			return;
		}
		issueConfirmationTokenAndSend(consent, normGuardian, now, true);
	}

	private void issueConfirmationTokenAndSend(
			GuardianConsent consent,
			String normalizedGuardianEmail,
			Instant now,
			boolean revokePrevious
	) {
		if (revokePrevious) {
			tokenRepository.revokeActiveForConsent(consent.getId(), now);
		}
		String rawToken = generateSecureToken();
		Instant expiresAt = now.plus(TOKEN_EXPIRY);
		GuardianConsentToken token = new GuardianConsentToken(
				UUID.randomUUID(),
				consent.getId(),
				consent.getMinorUserId(),
				sha256Hex(rawToken),
				expiresAt,
				now
		);
		tokenRepository.save(token);
		if (revokePrevious) {
			consent.recordEmailDispatched(now);
			consentRepository.saveAndFlush(consent);
		}
		if (outboxService != null && emailSender != null && emailSender.isAvailable()) {
			String confirmUrl = emailSender.buildConfirmUrl(rawToken);
			outboxService.enqueueGuardianConsentEmail(normalizedGuardianEmail, confirmUrl, expiresAt);
			log.info("Enqueued async guardian consent email outbox job consentId={}", consent.getId());
		} else if (emailSender != null) {
			emailSender.sendConfirmationEmail(
					normalizedGuardianEmail,
					rawToken,
					consent.getGuardianRelationship().name(),
					consent.getPolicyVersion(),
					expiresAt
			);
		}
	}

	private String generateSecureToken() {
		byte[] bytes = new byte[TOKEN_BYTES];
		secureRandom.nextBytes(bytes);
		return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
	}

	@Transactional(readOnly = true)
	public List<GuardianConsentResponse> listConsents(GuardianConsentStatus statusFilter) {
		List<GuardianConsent> rows = statusFilter != null
				? consentRepository.findAllByStatusOrderByCreatedAtDesc(statusFilter)
				: consentRepository.findAllByOrderByCreatedAtDesc();
		return rows.stream().map(GuardianConsentResponse::from).toList();
	}

	@Transactional(readOnly = true)
	public GuardianConsentSummaryResponse getSummary() {
		return new GuardianConsentSummaryResponse(
				consentRepository.countByStatus(GuardianConsentStatus.PENDING),
				consentRepository.countByStatus(GuardianConsentStatus.VERIFIED),
				consentRepository.countByStatus(GuardianConsentStatus.REJECTED),
				consentRepository.countByStatus(GuardianConsentStatus.REVOKED),
				consentRepository.countByStatus(GuardianConsentStatus.EXPIRED),
				GuardianConsent.DEFAULT_POLICY_VERSION
		);
	}

	@Transactional(readOnly = true)
	public List<GuardianConsentAuditResponse> getHistory(UUID consentId) {
		requireConsent(consentId);
		return auditLogRepository.findAllByConsentIdOrderByCreatedAtDesc(consentId)
				.stream()
				.map(GuardianConsentAuditResponse::from)
				.toList();
	}

	/**
	 * Marks a PENDING consent record as VERIFIED only when backed by non-blank verification evidence.
	 * Admins cannot bypass verification without an evidence reference.
	 */
	@Transactional
	public GuardianConsentResponse verifyConsent(
			UUID consentId,
			UUID actorAdminId,
			String verificationEvidenceRef,
			String note
	) {
		if (verificationEvidenceRef == null || verificationEvidenceRef.trim().length() < 6) {
			throw new InvalidAdminRequestException(
					"Verification evidence reference (minimum 6 characters) is required; consent cannot be verified by toggle alone."
			);
		}
		GuardianConsent consent = requireConsent(consentId);
		Instant now = Instant.now();
		if (consent.getStatus() == GuardianConsentStatus.PENDING
				&& consent.getExpiresAt() != null
				&& !consent.getExpiresAt().isAfter(now)) {
			GuardianConsentStatus prev = consent.getStatus();
			consent.markExpired(now);
			consentRepository.saveAndFlush(consent);
			recordAudit(consent, GuardianConsentAction.EXPIRED, prev, GuardianConsentStatus.EXPIRED,
					actorAdminId, "Consent request expired before verification.", now);
			throw new RuleConflictException("Consent request has expired and cannot be verified.");
		}
		if (consent.getStatus() != GuardianConsentStatus.PENDING) {
			throw new RuleConflictException(
					"Only PENDING consent records can be verified (current status: " + consent.getStatus() + ")."
			);
		}

		GuardianConsentStatus prev = consent.getStatus();
		consent.markVerified(verificationEvidenceRef.trim(), now);
		GuardianConsent saved = consentRepository.saveAndFlush(consent);

		AuthUser minor = authUserRepository.findById(saved.getMinorUserId())
				.orElseThrow(() -> new RuleNotFoundException("Associated minor account not found."));
		minor.setGuardianConsentStatus(GuardianConsentStatus.VERIFIED.name());
		minor.setEnabled(true);
		authUserRepository.saveAndFlush(minor);
		if (tokenVersionStore != null) {
			tokenVersionStore.syncUserVersion(minor.getId(), minor.getTokenVersion(), true);
		}

		recordAudit(saved, GuardianConsentAction.VERIFIED, prev, GuardianConsentStatus.VERIFIED,
				actorAdminId, sanitizeNote(note, "Verified with evidence reference."), now);
		log.info("Verified guardian consent id={} minorUserId={} actorAdminId={}",
				saved.getId(), saved.getMinorUserId(), actorAdminId);
		return GuardianConsentResponse.from(saved);
	}

	@Transactional
	public GuardianConsentResponse rejectConsent(UUID consentId, UUID actorAdminId, String note) {
		GuardianConsent consent = requireConsent(consentId);
		if (consent.getStatus() != GuardianConsentStatus.PENDING) {
			throw new RuleConflictException(
					"Only PENDING consent records can be rejected (current status: " + consent.getStatus() + ")."
			);
		}

		Instant now = Instant.now();
		GuardianConsentStatus prev = consent.getStatus();
		consent.markRejected(now);
		GuardianConsent saved = consentRepository.saveAndFlush(consent);

		restrictMinorAccount(saved.getMinorUserId(), GuardianConsentStatus.REJECTED);
		recordAudit(saved, GuardianConsentAction.REJECTED, prev, GuardianConsentStatus.REJECTED,
				actorAdminId, sanitizeNote(note, "Guardian consent rejected."), now);
		log.info("Rejected guardian consent id={} minorUserId={} actorAdminId={}",
				saved.getId(), saved.getMinorUserId(), actorAdminId);
		return GuardianConsentResponse.from(saved);
	}

	@Transactional
	public GuardianConsentResponse revokeConsent(UUID consentId, UUID actorUserId, String note) {
		GuardianConsent consent = requireConsent(consentId);
		if (consent.getStatus() != GuardianConsentStatus.PENDING
				&& consent.getStatus() != GuardianConsentStatus.VERIFIED) {
			throw new RuleConflictException(
					"Consent record cannot be revoked from status " + consent.getStatus() + "."
			);
		}

		Instant now = Instant.now();
		GuardianConsentStatus prev = consent.getStatus();
		consent.markRevoked(now);
		GuardianConsent saved = consentRepository.saveAndFlush(consent);

		restrictMinorAccount(saved.getMinorUserId(), GuardianConsentStatus.REVOKED);
		recordAudit(saved, GuardianConsentAction.REVOKED, prev, GuardianConsentStatus.REVOKED,
				actorUserId, sanitizeNote(note, "Guardian consent revoked."), now);
		log.info("Revoked guardian consent id={} minorUserId={} actorUserId={}",
				saved.getId(), saved.getMinorUserId(), actorUserId);
		return GuardianConsentResponse.from(saved);
	}

	/**
	 * Internal-only eligibility lookup returning server-calculated age and consent status.
	 * Never returns raw dateOfBirth or guardian contact data.
	 */
	@Transactional(readOnly = true)
	public UserEligibilityResponse resolveUserEligibility(UUID userId) {
		AuthUser user = authUserRepository.findById(userId)
				.orElseThrow(() -> new RuleNotFoundException("User not found."));
		LocalDate dob = user.getDateOfBirth();
		Integer ageYears = null;
		boolean isMinor = user.isMinor();
		if (dob != null) {
			ageYears = Period.between(dob, LocalDate.now(ZoneOffset.UTC)).getYears();
			isMinor = ageYears < 18 || isMinor;
		}
		return new UserEligibilityResponse(
				user.getId(),
				dob != null,
				ageYears,
				isMinor,
				user.getGuardianConsentStatus()
		);
	}

	private void restrictMinorAccount(UUID minorUserId, GuardianConsentStatus status) {
		authUserRepository.findById(minorUserId).ifPresent(minor -> {
			minor.setGuardianConsentStatus(status.name());
			minor.setEnabled(false);
			minor.incrementTokenVersion();
			authUserRepository.saveAndFlush(minor);
			if (refreshTokenStore != null) {
				refreshTokenStore.revokeAllForUser(minor.getId());
			}
			if (tokenVersionStore != null) {
				tokenVersionStore.syncUserVersion(minor.getId(), minor.getTokenVersion(), false);
			}
		});
	}

	private GuardianConsent requireConsent(UUID id) {
		return consentRepository.findById(id)
				.orElseThrow(() -> new RuleNotFoundException("Guardian consent record not found."));
	}

	private void recordAudit(
			GuardianConsent consent,
			GuardianConsentAction action,
			GuardianConsentStatus previousStatus,
			GuardianConsentStatus newStatus,
			UUID actorUserId,
			String note,
			Instant now
	) {
		auditLogRepository.save(new GuardianConsentAuditLog(
				UUID.randomUUID(),
				consent.getId(),
				consent.getMinorUserId(),
				action,
				previousStatus,
				newStatus,
				actorUserId,
				consent.getPolicyVersion(),
				note,
				now
		));
	}

	private static GuardianRelationship parseRelationship(String raw) {
		if (raw == null || raw.isBlank()) {
			throw new InvalidAdminRequestException("Guardian relationship is required (PARENT or LEGAL_GUARDIAN).");
		}
		try {
			return GuardianRelationship.valueOf(raw.trim().toUpperCase(Locale.ROOT));
		} catch (IllegalArgumentException ex) {
			throw new InvalidAdminRequestException("Guardian relationship must be PARENT or LEGAL_GUARDIAN.");
		}
	}

	private static String sanitizeNote(String note, String fallback) {
		if (note == null || note.isBlank()) {
			return fallback;
		}
		String trimmed = note.trim();
		return trimmed.length() > 500 ? trimmed.substring(0, 500) : trimmed;
	}

	static String sha256Hex(String value) {
		try {
			MessageDigest digest = MessageDigest.getInstance("SHA-256");
			return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
		} catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException("SHA-256 unavailable", ex);
		}
	}

	static String maskEmail(String email) {
		int at = email.indexOf('@');
		if (at <= 0) {
			return "***";
		}
		String local = email.substring(0, at);
		String domain = email.substring(at);
		String prefix = local.length() <= 1 ? "*" : local.charAt(0) + "***";
		return prefix + domain;
	}
}
