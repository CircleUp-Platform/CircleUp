package com.circleup.auth.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/**
 * Single-use, expiring, SHA-256 hashed guardian email confirmation token.
 * Raw tokens are NEVER persisted or logged.
 */
@Entity
@Table(name = "guardian_consent_tokens", schema = "auth")
public class GuardianConsentToken {

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Column(name = "consent_id", nullable = false, updatable = false)
	private UUID consentId;

	@Column(name = "minor_user_id", nullable = false, updatable = false)
	private UUID minorUserId;

	@Column(name = "token_hash", nullable = false, unique = true, length = 64, updatable = false)
	private String tokenHash;

	@Column(name = "expires_at", nullable = false, updatable = false)
	private Instant expiresAt;

	@Column(name = "used_at")
	private Instant usedAt;

	@Column(name = "revoked_at")
	private Instant revokedAt;

	@Column(name = "action_taken", length = 24)
	private String actionTaken;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	protected GuardianConsentToken() {
	}

	public GuardianConsentToken(
			UUID id,
			UUID consentId,
			UUID minorUserId,
			String tokenHash,
			Instant expiresAt,
			Instant createdAt
	) {
		this.id = id;
		this.consentId = consentId;
		this.minorUserId = minorUserId;
		this.tokenHash = tokenHash;
		this.expiresAt = expiresAt;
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

	public String getTokenHash() {
		return tokenHash;
	}

	public Instant getExpiresAt() {
		return expiresAt;
	}

	public Instant getUsedAt() {
		return usedAt;
	}

	public Instant getRevokedAt() {
		return revokedAt;
	}

	public String getActionTaken() {
		return actionTaken;
	}

	public Instant getCreatedAt() {
		return createdAt;
	}

	public boolean isUsable(Instant now) {
		return usedAt == null && revokedAt == null && expiresAt.isAfter(now);
	}

	public void markUsed(String action, Instant now) {
		this.usedAt = now;
		this.actionTaken = action;
	}

	public void markRevoked(Instant now) {
		this.revokedAt = now;
	}
}
