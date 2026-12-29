package com.circleup.chat.dto;

import com.circleup.chat.entity.ConversationType;
import com.circleup.chat.entity.MessageType;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class ChatDtos {
	private ChatDtos() {}

	public record CreateDirectConversationRequest(@NotNull UUID targetUserId) {}

	public record SendMessageRequest(
			@Size(max = 4000) String content,
			MessageType messageType,
			UUID attachmentMediaId,
			@Size(max = 100) String attachmentMimeType,
			Long attachmentSizeBytes,
			@Size(max = 255) String attachmentFilename,
			UUID replyToMessageId
	) {
		public SendMessageRequest(String content, MessageType messageType) {
			this(content, messageType, null, null, null, null, null);
		}
		public SendMessageRequest(
				String content,
				MessageType messageType,
				UUID attachmentMediaId,
				String attachmentMimeType,
				Long attachmentSizeBytes,
				String attachmentFilename
		) {
			this(content, messageType, attachmentMediaId, attachmentMimeType, attachmentSizeBytes, attachmentFilename, null);
		}
	}

	public record UpdateReadPositionRequest(@NotNull UUID lastReadMessageId) {}

	public record TypingRequest(boolean typing) {}

	public record EditMessageRequest(@Size(max = 4000) String content) {}

	public record ReactRequest(@Size(min = 1, max = 16) String emoji) {}

	public record ForwardRequest(
			@NotNull List<UUID> messageIds,
			@NotNull List<UUID> targetConversationIds
	) {}

	public record ConversationPreferencesRequest(Boolean muted, Boolean pinned) {}

	public record ReactionSummary(String emoji, long count, boolean reactedByMe) {}

	public record MessageInfoResponse(
			UUID messageId,
			Instant sentAt,
			Instant editedAt,
			List<ParticipantReadStatus> participants
	) {}

	public record ParticipantReadStatus(UUID userId, boolean read, Instant readAt) {}

	public record PresenceResponse(Map<String, Boolean> online) {}

	public record ParticipantResponse(
			UUID userId,
			Instant joinedAt,
			UUID lastReadMessageId,
			Instant lastReadAt
	) {}

	public record MessageResponse(
			UUID messageId,
			UUID conversationId,
			UUID senderId,
			String content,
			MessageType messageType,
			Instant createdAt,
			Instant editedAt,
			Instant deletedAt,
			UUID attachmentMediaId,
			String attachmentMimeType,
			Long attachmentSizeBytes,
			String attachmentFilename,
			UUID replyToMessageId,
			String attachmentCategory,
			boolean hasPrivateAttachment,
			boolean forwarded,
			boolean pinned,
			boolean starredByMe,
			List<ReactionSummary> reactions
	) {
		public MessageResponse(
				UUID messageId,
				UUID conversationId,
				UUID senderId,
				String content,
				MessageType messageType,
				Instant createdAt,
				Instant editedAt,
				Instant deletedAt
		) {
			this(messageId, conversationId, senderId, content, messageType, createdAt, editedAt, deletedAt,
					null, null, null, null, null, null, false, false, false, false, List.of());
		}
	}

	public record ConversationResponse(
			UUID conversationId,
			ConversationType type,
			UUID groupId,
			UUID createdBy,
			Instant createdAt,
			Instant updatedAt,
			List<ParticipantResponse> participants,
			MessageResponse lastMessage,
			long unreadCount,
			boolean muted,
			boolean pinned
	) {
		public ConversationResponse(
				UUID conversationId,
				ConversationType type,
				UUID groupId,
				UUID createdBy,
				Instant createdAt,
				Instant updatedAt,
				List<ParticipantResponse> participants,
				MessageResponse lastMessage,
				long unreadCount
		) {
			this(conversationId, type, groupId, createdBy, createdAt, updatedAt, participants, lastMessage, unreadCount, false, false);
		}
	}

	public record MessagePageResponse(
			List<MessageResponse> items,
			int page,
			int size,
			long totalElements,
			int totalPages,
			boolean hasNext
	) {}

	public record UserSearchResult(
			String userId,
			String fullName,
			String email,
			String avatarUrl
	) {}

	public record ChatBroadcastEvent(
			String eventType,
			UUID conversationId,
			MessageResponse message,
			UUID userId,
			UUID lastReadMessageId,
			Instant timestamp,
			Boolean typing
	) {
		public static final String TYPE_MESSAGE_CREATED = "MESSAGE_CREATED";
		public static final String TYPE_MESSAGE_UPDATED = "MESSAGE_UPDATED";
		public static final String TYPE_MESSAGE_DELETED = "MESSAGE_DELETED";
		public static final String TYPE_READ_UPDATED = "READ_UPDATED";
		public static final String TYPE_TYPING = "TYPING";

		public ChatBroadcastEvent(
				String eventType,
				UUID conversationId,
				MessageResponse message,
				UUID userId,
				UUID lastReadMessageId,
				Instant timestamp
		) {
			this(eventType, conversationId, message, userId, lastReadMessageId, timestamp, null);
		}
	}
}
