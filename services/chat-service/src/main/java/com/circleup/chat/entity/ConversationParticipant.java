package com.circleup.chat.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "conversation_participants")
public class ConversationParticipant {

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Column(name = "conversation_id", nullable = false, updatable = false)
	private UUID conversationId;

	@Column(name = "user_id", nullable = false, updatable = false)
	private UUID userId;

	@Column(name = "joined_at", nullable = false, updatable = false)
	private Instant joinedAt;

	@Column(name = "last_read_message_id")
	private UUID lastReadMessageId;

	@Column(name = "last_read_at")
	private Instant lastReadAt;

	@Column(name = "muted", nullable = false)
	private boolean muted;

	@Column(name = "pinned", nullable = false)
	private boolean pinned;

	protected ConversationParticipant() {}

	public ConversationParticipant(UUID id, UUID conversationId, UUID userId, Instant joinedAt) {
		this.id = id;
		this.conversationId = conversationId;
		this.userId = userId;
		this.joinedAt = joinedAt;
	}

	public void markRead(UUID messageId, Instant readAt) {
		this.lastReadMessageId = messageId;
		this.lastReadAt = readAt;
	}

	public void setMuted(boolean muted) { this.muted = muted; }
	public void setPinned(boolean pinned) { this.pinned = pinned; }

	public UUID getId() { return id; }
	public UUID getConversationId() { return conversationId; }
	public UUID getUserId() { return userId; }
	public Instant getJoinedAt() { return joinedAt; }
	public UUID getLastReadMessageId() { return lastReadMessageId; }
	public Instant getLastReadAt() { return lastReadAt; }
	public boolean isMuted() { return muted; }
	public boolean isPinned() { return pinned; }
}
