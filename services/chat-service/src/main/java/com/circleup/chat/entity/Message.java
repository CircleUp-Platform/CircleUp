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

	@Column(name = "attachment_media_id")
	private UUID attachmentMediaId;

	@Column(name = "attachment_mime_type", length = 100)
	private String attachmentMimeType;

	@Column(name = "attachment_size_bytes")
	private Long attachmentSizeBytes;

	@Column(name = "attachment_filename", length = 255)
	private String attachmentFilename;

	@Column(name = "reply_to_message_id")
	private UUID replyToMessageId;

	@Column(name = "attachment_object_key", length = 512)
	private String attachmentObjectKey;

	@Column(name = "attachment_category", length = 20)
	private String attachmentCategory;

	@Column(name = "forwarded", nullable = false)
	private boolean forwarded;

	@Column(name = "pinned", nullable = false)
	private boolean pinned;

	@Column(name = "pinned_at")
	private Instant pinnedAt;

	@Column(name = "pinned_by")
	private UUID pinnedBy;

	protected Message() {}

	public Message(UUID id, UUID conversationId, UUID senderId, String content, MessageType messageType, Instant createdAt) {
		this.id = id;
		this.conversationId = conversationId;
		this.senderId = senderId;
		this.content = content;
		this.messageType = messageType;
		this.createdAt = createdAt;
	}

	public void setAttachment(UUID mediaId, String mimeType, Long sizeBytes, String filename) {
		this.attachmentMediaId = mediaId;
		this.attachmentMimeType = mimeType;
		this.attachmentSizeBytes = sizeBytes;
		this.attachmentFilename = filename;
	}

	public void setPrivateAttachment(String objectKey, String mimeType, Long sizeBytes, String filename, String category) {
		this.attachmentObjectKey = objectKey;
		this.attachmentMimeType = mimeType;
		this.attachmentSizeBytes = sizeBytes;
		this.attachmentFilename = filename;
		this.attachmentCategory = category;
	}

	public void setReplyToMessageId(UUID replyToMessageId) {
		this.replyToMessageId = replyToMessageId;
	}

	public void setForwarded(boolean forwarded) {
		this.forwarded = forwarded;
	}

	public void edit(String newContent, Instant now) {
		this.content = newContent;
		this.editedAt = now;
	}

	public void togglePin(UUID actorId, Instant now) {
		if (this.pinned) {
			this.pinned = false;
			this.pinnedAt = null;
			this.pinnedBy = null;
		} else {
			this.pinned = true;
			this.pinnedAt = now;
			this.pinnedBy = actorId;
		}
	}

	public void softDelete(Instant now) {
		this.deletedAt = now;
		this.content = "This message was deleted";
		this.attachmentMediaId = null;
		this.attachmentObjectKey = null;
		this.attachmentMimeType = null;
		this.attachmentSizeBytes = null;
		this.attachmentFilename = null;
		this.attachmentCategory = null;
	}

	public UUID getId() { return id; }
	public UUID getConversationId() { return conversationId; }
	public UUID getSenderId() { return senderId; }
	public String getContent() { return content; }
	public MessageType getMessageType() { return messageType; }
	public Instant getCreatedAt() { return createdAt; }
	public Instant getEditedAt() { return editedAt; }
	public Instant getDeletedAt() { return deletedAt; }
	public UUID getAttachmentMediaId() { return attachmentMediaId; }
	public String getAttachmentMimeType() { return attachmentMimeType; }
	public Long getAttachmentSizeBytes() { return attachmentSizeBytes; }
	public String getAttachmentFilename() { return attachmentFilename; }
	public UUID getReplyToMessageId() { return replyToMessageId; }
	public String getAttachmentObjectKey() { return attachmentObjectKey; }
	public String getAttachmentCategory() { return attachmentCategory; }
	public boolean isForwarded() { return forwarded; }
	public boolean isPinned() { return pinned; }
	public Instant getPinnedAt() { return pinnedAt; }
	public UUID getPinnedBy() { return pinnedBy; }
}
