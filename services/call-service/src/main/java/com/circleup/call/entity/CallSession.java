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
@Table(name = "call_sessions", schema = "call_service")
public class CallSession {

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Column(name = "group_id", updatable = false)
	private UUID groupId;

	@Column(name = "recipient_user_id", updatable = false)
	private UUID recipientUserId;

	@Column(name = "conversation_id", updatable = false)
	private UUID conversationId;

	@Column(name = "event_id", updatable = false)
	private UUID eventId;

	@Column(name = "group_name", length = 200)
	private String groupName;

	@Column(name = "active_group_id")
	private UUID activeGroupId;

	@Column(name = "created_by_user_id", nullable = false, updatable = false)
	private UUID createdByUserId;

	@Column(name = "room_name", nullable = false, unique = true, length = 128, updatable = false)
	private String roomName;

	@Enumerated(EnumType.STRING)
	@Column(name = "call_type", nullable = false, length = 16, updatable = false)
	private CallType callType;

	@Enumerated(EnumType.STRING)
	@Column(name = "status", nullable = false, length = 16)
	private CallStatus status;

	@Column(name = "started_at", nullable = false, updatable = false)
	private Instant startedAt;

	@Column(name = "ended_at")
	private Instant endedAt;

	@Column(name = "ended_by_user_id")
	private UUID endedByUserId;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	protected CallSession() {
	}

	public CallSession(UUID id, UUID groupId, UUID createdByUserId, String roomName, CallType callType, Instant now) {
		this(id, groupId, null, createdByUserId, roomName, callType, now);
	}

	public CallSession(UUID id, UUID groupId, String groupName, UUID createdByUserId, String roomName, CallType callType, Instant now) {
		this.id = id;
		this.groupId = groupId;
		this.groupName = groupName;
		this.activeGroupId = groupId;
		this.createdByUserId = createdByUserId;
		this.roomName = roomName;
		this.callType = callType;
		this.status = CallStatus.ACTIVE;
		this.startedAt = now;
		this.createdAt = now;
		this.updatedAt = now;
	}

	public static CallSession createDirect(
			UUID id,
			UUID createdByUserId,
			UUID recipientUserId,
			UUID conversationId,
			String roomName,
			CallType callType,
			Instant now
	) {
		CallSession s = new CallSession();
		s.id = id;
		s.groupId = null;
		s.groupName = null;
		s.activeGroupId = null;
		s.recipientUserId = recipientUserId;
		s.conversationId = conversationId;
		s.createdByUserId = createdByUserId;
		s.roomName = roomName;
		s.callType = callType;
		s.status = CallStatus.ACTIVE;
		s.startedAt = now;
		s.createdAt = now;
		s.updatedAt = now;
		return s;
	}

	@PrePersist
	void onPrePersist() {
		Instant now = Instant.now();
		if (createdAt == null) createdAt = now;
		if (startedAt == null) startedAt = now;
		if (updatedAt == null) updatedAt = now;
	}

	@PreUpdate
	void onPreUpdate() {
		updatedAt = Instant.now();
	}

	public void end(UUID actorUserId, Instant now) {
		if (this.status == CallStatus.ENDED) {
			return;
		}
		this.status = CallStatus.ENDED;
		this.activeGroupId = null;
		this.endedAt = now;
		this.endedByUserId = actorUserId;
		this.updatedAt = now;
	}

	public UUID getId() { return id; }
	public UUID getGroupId() { return groupId; }
	public UUID getRecipientUserId() { return recipientUserId; }
	public UUID getConversationId() { return conversationId; }
	public void setConversationId(UUID conversationId) { this.conversationId = conversationId; }
	public boolean isDirect() { return groupId == null && recipientUserId != null; }
	public UUID getEventId() { return eventId; }
	public void setEventId(UUID eventId) { this.eventId = eventId; }
	public String getGroupName() { return groupName; }
	public UUID getActiveGroupId() { return activeGroupId; }
	public UUID getCreatedByUserId() { return createdByUserId; }
	public String getRoomName() { return roomName; }
	public CallType getCallType() { return callType; }
	public CallStatus getStatus() { return status; }
	public Instant getStartedAt() { return startedAt; }
	public Instant getEndedAt() { return endedAt; }
	public UUID getEndedByUserId() { return endedByUserId; }
	public Instant getCreatedAt() { return createdAt; }
	public Instant getUpdatedAt() { return updatedAt; }
}
