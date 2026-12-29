package com.circleup.chat.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "message_hidden")
public class MessageHidden {

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Column(name = "message_id", nullable = false, updatable = false)
	private UUID messageId;

	@Column(name = "user_id", nullable = false, updatable = false)
	private UUID userId;

	@Column(name = "hidden_at", nullable = false, updatable = false)
	private Instant hiddenAt;

	protected MessageHidden() {}

	public MessageHidden(UUID id, UUID messageId, UUID userId, Instant hiddenAt) {
		this.id = id;
		this.messageId = messageId;
		this.userId = userId;
		this.hiddenAt = hiddenAt;
	}

	public UUID getId() { return id; }
	public UUID getMessageId() { return messageId; }
	public UUID getUserId() { return userId; }
	public Instant getHiddenAt() { return hiddenAt; }
}
