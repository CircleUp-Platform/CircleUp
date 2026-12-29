package com.circleup.call.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "call_participants", schema = "call_service")
public class CallParticipant {

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Column(name = "call_id", nullable = false, updatable = false)
	private UUID callId;

	@Column(name = "user_id", nullable = false, updatable = false)
	private UUID userId;

	@Enumerated(EnumType.STRING)
	@Column(name = "status", nullable = false, length = 16)
	private ParticipantStatus status;

	@Column(name = "joined_at")
	private Instant joinedAt;

	@Column(name = "left_at")
	private Instant leftAt;

	@Column(name = "invited_at")
	private Instant invitedAt;

	@Column(name = "responded_at")
	private Instant respondedAt;

	@Column(name = "ring_expires_at")
	private Instant ringExpiresAt;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	protected CallParticipant() {
	}

	public CallParticipant(UUID id, UUID callId, UUID userId, Instant now) {
		this.id = id;
		this.callId = callId;
		this.userId = userId;
		this.status = ParticipantStatus.JOINED;
		this.joinedAt = now;
		this.createdAt = now;
		this.updatedAt = now;
	}

	public static CallParticipant ringing(UUID id, UUID callId, UUID userId, Instant now, Instant ringExpiresAt) {
		CallParticipant participant = new CallParticipant();
		participant.id = id;
		participant.callId = callId;
		participant.userId = userId;
		participant.status = ParticipantStatus.RINGING;
		participant.invitedAt = now;
		participant.ringExpiresAt = ringExpiresAt;
		participant.createdAt = now;
		participant.updatedAt = now;
		return participant;
	}

	public static CallParticipant busy(UUID id, UUID callId, UUID userId, Instant now) {
		CallParticipant participant = new CallParticipant();
		participant.id = id;
		participant.callId = callId;
		participant.userId = userId;
		participant.status = ParticipantStatus.BUSY;
		participant.invitedAt = now;
		participant.respondedAt = now;
		participant.createdAt = now;
		participant.updatedAt = now;
		return participant;
	}

	@PrePersist
	void onPrePersist() {
		Instant now = Instant.now();
		if (createdAt == null) createdAt = now;
		if (status == ParticipantStatus.JOINED && joinedAt == null) joinedAt = now;
		if (updatedAt == null) updatedAt = now;
	}

	@PreUpdate
	void onPreUpdate() {
		updatedAt = Instant.now();
	}

	public void accept(Instant now) {
		this.status = ParticipantStatus.JOINED;
		this.joinedAt = now;
		this.leftAt = null;
		this.respondedAt = now;
		this.updatedAt = now;
	}

	public void decline(Instant now) {
		this.status = ParticipantStatus.DECLINED;
		this.respondedAt = now;
		this.updatedAt = now;
	}

	public void markMissed(Instant now) {
		this.status = ParticipantStatus.MISSED;
		this.updatedAt = now;
	}

	public void cancelInvitation(Instant now) {
		this.status = ParticipantStatus.CANCELLED;
		this.updatedAt = now;
	}

	public void rejoin(Instant now) {
		this.status = ParticipantStatus.JOINED;
		this.joinedAt = now;
		this.leftAt = null;
		this.updatedAt = now;
	}

	public void leave(Instant now) {
		this.status = ParticipantStatus.LEFT;
		this.leftAt = now;
		this.updatedAt = now;
	}

	public UUID getId() { return id; }
	public UUID getCallId() { return callId; }
	public UUID getUserId() { return userId; }
	public ParticipantStatus getStatus() { return status; }
	public Instant getJoinedAt() { return joinedAt; }
	public Instant getLeftAt() { return leftAt; }
	public Instant getInvitedAt() { return invitedAt; }
	public Instant getRespondedAt() { return respondedAt; }
	public Instant getRingExpiresAt() { return ringExpiresAt; }
	public Instant getCreatedAt() { return createdAt; }
	public Instant getUpdatedAt() { return updatedAt; }
}
