package com.circleup.location.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/**
 * Privacy-preserving location sharing session metadata.
 * Stores only session lifecycle timestamps and group/user ownership; coordinates are never persisted here.
 */
@Entity
@Table(name = "location_share_sessions")
public class LocationShareSession {

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Column(name = "group_id", nullable = false, updatable = false)
	private UUID groupId;

	@Column(name = "user_id", nullable = false, updatable = false)
	private UUID userId;

	@Column(name = "active_user_id")
	private UUID activeUserId;

	@Enumerated(EnumType.STRING)
	@Column(name = "status", nullable = false, length = 20)
	private ShareSessionStatus status;

	@Column(name = "started_at", nullable = false, updatable = false)
	private Instant startedAt;

	@Column(name = "expires_at", nullable = false)
	private Instant expiresAt;

	@Column(name = "stopped_at")
	private Instant stoppedAt;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	protected LocationShareSession() {
	}

	public LocationShareSession(
			UUID id,
			UUID groupId,
			UUID userId,
			Instant startedAt,
			Instant expiresAt
	) {
		this.id = Objects.requireNonNull(id, "id must not be null");
		this.groupId = Objects.requireNonNull(groupId, "groupId must not be null");
		this.userId = Objects.requireNonNull(userId, "userId must not be null");
		this.startedAt = Objects.requireNonNull(startedAt, "startedAt must not be null");
		this.expiresAt = Objects.requireNonNull(expiresAt, "expiresAt must not be null");
		this.status = ShareSessionStatus.ACTIVE;
		this.activeUserId = userId;
	}

	@PrePersist
	void onCreate() {
		Instant now = Instant.now();
		if (createdAt == null) {
			createdAt = now;
		}
		if (updatedAt == null) {
			updatedAt = now;
		}
		syncActiveMarker();
	}

	@PreUpdate
	void onUpdate() {
		updatedAt = Instant.now();
		syncActiveMarker();
	}

	private void syncActiveMarker() {
		this.activeUserId = this.status == ShareSessionStatus.ACTIVE ? this.userId : null;
	}

	public void stop(Instant now) {
		this.status = ShareSessionStatus.STOPPED;
		this.stoppedAt = Objects.requireNonNull(now, "now must not be null");
		this.activeUserId = null;
	}

	public void expire(Instant now) {
		this.status = ShareSessionStatus.EXPIRED;
		this.stoppedAt = Objects.requireNonNull(now, "now must not be null");
		this.activeUserId = null;
	}

	public void renew(Instant newExpiresAt) {
		this.expiresAt = Objects.requireNonNull(newExpiresAt, "newExpiresAt must not be null");
		this.status = ShareSessionStatus.ACTIVE;
		this.activeUserId = this.userId;
		this.stoppedAt = null;
	}

	public UUID getId() {
		return id;
	}

	public UUID getGroupId() {
		return groupId;
	}

	public UUID getUserId() {
		return userId;
	}

	public UUID getActiveUserId() {
		return activeUserId;
	}

	public ShareSessionStatus getStatus() {
		return status;
	}

	public Instant getStartedAt() {
		return startedAt;
	}

	public Instant getExpiresAt() {
		return expiresAt;
	}

	public Instant getStoppedAt() {
		return stoppedAt;
	}

	public Instant getCreatedAt() {
		return createdAt;
	}

	public Instant getUpdatedAt() {
		return updatedAt;
	}
}
