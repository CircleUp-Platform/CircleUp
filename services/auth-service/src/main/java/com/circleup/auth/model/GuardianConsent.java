package com.circleup.auth.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/**
 * Privacy-minimized guardian consent record mapped to auth.guardian_consents.
 * Never stores raw guardian passwords, identity documents, or unmasked contact details.
 */
@Entity
@Table(name = "guardian_consents", schema = "auth")
public class GuardianConsent {

	public static final String DEFAULT_POLICY_VERSION = "v1.0-dpdp";
	public static final String METHOD_PENDING_EXTERNAL = "PENDING_EXTERNAL_VERIFICATION";
	public static final String METHOD_VERIFIED_EVIDENCE = "SIGNED_EVIDENCE_REF";

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Column(name = "minor_user_id", nullable = false, unique = true, updatable = false)
	private UUID minorUserId;

	@Column(name = "guardian_contact_hash", nullable = false, length = 64)
	private String guardianContactHash;

	@Column(name = "guardian_contact_masked", nullable = false, length = 160)
	private String guardianContactMasked;

	@Enumerated(EnumType.STRING)
	@Column(name = "guardian_relationship", nullable = false, length = 32)
	private GuardianRelationship guardianRelationship;

	@Enumerated(EnumType.STRING)
	@Column(name = "status", nullable = false, length = 24)
	private GuardianConsentStatus status;

	@Column(name = "verification_method", nullable = false, length = 48)
	private String verificationMethod;

	@Column(name = "verification_evidence_ref", length = 255)
	private String verificationEvidenceRef;

	@Column(name = "policy_version", nullable = false, length = 32)
	private String policyVersion;

	@Column(name = "contact_confirmation_status", nullable = false, length = 24)
	private String contactConfirmationStatus = "PENDING";

	@Column(name = "contact_confirmed_at")
	private Instant contactConfirmedAt;

	@Column(name = "legal_verification_status", nullable = false, length = 24)
	private String legalVerificationStatus = "NOT_VERIFIED";

	@Column(name = "last_email_sent_at")
	private Instant lastEmailSentAt;

	@Column(name = "email_send_count", nullable = false)
	private int emailSendCount = 0;

	@Column(name = "consented_at")
	private Instant consentedAt;

	@Column(name = "revoked_at")
	private Instant revokedAt;

	@Column(name = "expires_at")
	private Instant expiresAt;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	protected GuardianConsent() {
	}

	public GuardianConsent(
			UUID id,
			UUID minorUserId,
			String guardianContactHash,
			String guardianContactMasked,
			GuardianRelationship guardianRelationship,
			GuardianConsentStatus status,
			String verificationMethod,
			String policyVersion,
			Instant expiresAt,
			Instant now
	) {
		this.id = id;
		this.minorUserId = minorUserId;
		this.guardianContactHash = guardianContactHash;
		this.guardianContactMasked = guardianContactMasked;
		this.guardianRelationship = guardianRelationship;
		this.status = status;
		this.verificationMethod = verificationMethod;
		this.policyVersion = policyVersion;
		this.expiresAt = expiresAt;
		this.createdAt = now;
		this.updatedAt = now;
	}

	public UUID getId() {
		return id;
	}

	public UUID getMinorUserId() {
		return minorUserId;
	}

	public String getGuardianContactHash() {
		return guardianContactHash;
	}

	public String getGuardianContactMasked() {
		return guardianContactMasked;
	}

	public GuardianRelationship getGuardianRelationship() {
		return guardianRelationship;
	}

	public GuardianConsentStatus getStatus() {
		return status;
	}

	public String getVerificationMethod() {
		return verificationMethod;
	}

	public String getVerificationEvidenceRef() {
		return verificationEvidenceRef;
	}

	public String getPolicyVersion() {
		return policyVersion;
	}

	public String getContactConfirmationStatus() {
		return contactConfirmationStatus;
	}

	public Instant getContactConfirmedAt() {
		return contactConfirmedAt;
	}

	public String getLegalVerificationStatus() {
		return legalVerificationStatus;
	}

	public Instant getLastEmailSentAt() {
		return lastEmailSentAt;
	}

	public int getEmailSendCount() {
		return emailSendCount;
	}

	public void recordEmailDispatched(Instant now) {
		this.lastEmailSentAt = now;
		this.emailSendCount += 1;
		this.updatedAt = now;
	}

	public void markContactConfirmed(Instant now) {
		this.contactConfirmationStatus = "CONFIRMED";
		this.contactConfirmedAt = now;
		this.legalVerificationStatus = "PENDING_PROVIDER";
		this.updatedAt = now;
	}

	public void markContactDeclined(Instant now) {
		this.contactConfirmationStatus = "DECLINED";
		this.status = GuardianConsentStatus.REJECTED;
		this.updatedAt = now;
	}

	public Instant getConsentedAt() {
		return consentedAt;
	}

	public Instant getRevokedAt() {
		return revokedAt;
	}

	public Instant getExpiresAt() {
		return expiresAt;
	}

	public Instant getCreatedAt() {
		return createdAt;
	}

	public Instant getUpdatedAt() {
		return updatedAt;
	}

	public void markVerified(String evidenceRef, Instant now) {
		this.status = GuardianConsentStatus.VERIFIED;
		this.legalVerificationStatus = "VERIFIED";
		this.verificationMethod = METHOD_VERIFIED_EVIDENCE;
		this.verificationEvidenceRef = evidenceRef;
		this.consentedAt = now;
		this.updatedAt = now;
	}

	public void markRejected(Instant now) {
		this.status = GuardianConsentStatus.REJECTED;
		this.updatedAt = now;
	}

	public void markRevoked(Instant now) {
		this.status = GuardianConsentStatus.REVOKED;
		this.revokedAt = now;
		this.updatedAt = now;
	}

	public void markExpired(Instant now) {
		this.status = GuardianConsentStatus.EXPIRED;
		this.updatedAt = now;
	}
}
