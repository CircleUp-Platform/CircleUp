package com.circleup.chat.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "messages")
public class Message {

	@Id
	@Column(name = "id", nullable = false, updatable = false)
	private UUID id;

	@Column(name = "conversation_id", nullable = false, updatable = false)
	private UUID conversationId;

	@Column(name = "sender_id", nullable = false, updatable = false)
	private UUID senderId;

	@Column(name = "content", nullable = false, length = 4000)
	private String content;

	@Enumerated(EnumType.STRING)
	@Column(name = "message_type", nullable = false, length = 20)
	private MessageType messageType;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	@Column(name = "edited_at")
	private Instant editedAt;

	@Column(name = "deleted_at")
	private Instant deletedAt;

	protected Message() {}

	public Message(UUID id, UUID conversationId, UUID senderId, String content, MessageType messageType, Instant createdAt) {
		this.id = id;
		this.conversationId = conversationId;
		this.senderId = senderId;
		this.content = content;
		this.messageType = messageType;
		this.createdAt = createdAt;
	}

	public UUID getId() { return id; }
	public UUID getConversationId() { return conversationId; }
	public UUID getSenderId() { return senderId; }
	public String getContent() { return content; }
	public MessageType getMessageType() { return messageType; }
	public Instant getCreatedAt() { return createdAt; }
	public Instant getEditedAt() { return editedAt; }
	public Instant getDeletedAt() { return deletedAt; }
}
