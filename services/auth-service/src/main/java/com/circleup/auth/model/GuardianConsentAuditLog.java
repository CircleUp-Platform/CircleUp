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
 * Immutable audit record for guardian consent lifecycle events (no sensitive PII stored).
 */
@Entity
@Table(name = "guardian_consent_audit_logs", schema = "auth")
public class GuardianConsentAuditLog {

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Column(name = "consent_id", nullable = false, updatable = false)
	private UUID consentId;

	@Column(name = "minor_user_id", nullable = false, updatable = false)
	private UUID minorUserId;

	@Enumerated(EnumType.STRING)
	@Column(name = "action", nullable = false, length = 32, updatable = false)
	private GuardianConsentAction action;

	@Enumerated(EnumType.STRING)
	@Column(name = "previous_status", length = 24, updatable = false)
	private GuardianConsentStatus previousStatus;

	@Enumerated(EnumType.STRING)
	@Column(name = "new_status", nullable = false, length = 24, updatable = false)
	private GuardianConsentStatus newStatus;

	@Column(name = "actor_user_id", updatable = false)
	private UUID actorUserId;

	@Column(name = "policy_version", nullable = false, length = 32, updatable = false)
	private String policyVersion;

	@Column(name = "note", length = 500, updatable = false)
	private String note;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	protected GuardianConsentAuditLog() {
	}

	public GuardianConsentAuditLog(
			UUID id,
			UUID consentId,
			UUID minorUserId,
			GuardianConsentAction action,
			GuardianConsentStatus previousStatus,
			GuardianConsentStatus newStatus,
			UUID actorUserId,
			String policyVersion,
			String note,
			Instant createdAt
	) {
		this.id = id;
		this.consentId = consentId;
		this.minorUserId = minorUserId;
		this.action = action;
		this.previousStatus = previousStatus;
		this.newStatus = newStatus;
		this.actorUserId = actorUserId;
		this.policyVersion = policyVersion;
		this.note = note;
		this.createdAt = createdAt;
	}

	public UUID getId() {
		return id;
	}

	public UUID getConsentId() {
		return consentId;
	}

	public UUID getMinorUserId() {
		return minorUserId;
	}

	public GuardianConsentAction getAction() {
		return action;
	}

	public GuardianConsentStatus getPreviousStatus() {
		return previousStatus;
	}

	public GuardianConsentStatus getNewStatus() {
		return newStatus;
	}

	public UUID getActorUserId() {
		return actorUserId;
	}

	public String getPolicyVersion() {
		return policyVersion;
	}

	public String getNote() {
		return note;
	}

	public Instant getCreatedAt() {
		return createdAt;
	}
}
