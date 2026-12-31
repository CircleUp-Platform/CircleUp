package com.circleup.auth.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/**
 * Single-use, expiring, SHA-256 hashed email verification OTP stored in {@code auth.email_verification_otps}.
 * Never stores or logs the plaintext OTP code.
 */
@Entity
@Table(name = "email_verification_otps", schema = "auth")
public class EmailVerificationOtp {

	@Id
	@GeneratedValue(strategy = GenerationType.UUID)
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@ManyToOne(fetch = FetchType.LAZY, optional = false)
	@JoinColumn(name = "user_id", nullable = false)
	private AuthUser user;

	@Column(name = "otp_hash", nullable = false, length = 64)
	private String otpHash;

	@Column(name = "attempt_count", nullable = false)
	private int attemptCount = 0;

	@Column(name = "max_attempts", nullable = false)
	private int maxAttempts = 5;

	@Column(name = "expires_at", nullable = false)
	private Instant expiresAt;

	@Column(name = "consumed_at")
	private Instant consumedAt;

	@Column(name = "invalidated_at")
	private Instant invalidatedAt;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	protected EmailVerificationOtp() {
	}

	public EmailVerificationOtp(AuthUser user, String otpHash, int maxAttempts, Instant expiresAt, Instant createdAt) {
		this.user = user;
		this.otpHash = otpHash;
		this.maxAttempts = maxAttempts;
		this.expiresAt = expiresAt;
		this.createdAt = createdAt;
	}

	public UUID getId() {
		return id;
	}

	public AuthUser getUser() {
		return user;
	}

	public String getOtpHash() {
		return otpHash;
	}

	public int getAttemptCount() {
		return attemptCount;
	}

	public void incrementAttemptCount() {
		this.attemptCount += 1;
	}

	public int getMaxAttempts() {
		return maxAttempts;
	}

	public Instant getExpiresAt() {
		return expiresAt;
	}

	public Instant getConsumedAt() {
		return consumedAt;
	}

	public void markConsumed(Instant now) {
		this.consumedAt = now;
	}

	public Instant getInvalidatedAt() {
		return invalidatedAt;
	}

	public void markInvalidated(Instant now) {
		this.invalidatedAt = now;
	}

	public Instant getCreatedAt() {
		return createdAt;
	}

	public boolean isActive(Instant now) {
		return consumedAt == null
				&& invalidatedAt == null
				&& expiresAt.isAfter(now)
				&& attemptCount < maxAttempts;
	}
}
