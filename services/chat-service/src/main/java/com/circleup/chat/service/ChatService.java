package com.circleup.chat.service;

import com.circleup.chat.client.FriendshipClient;
import com.circleup.chat.client.GroupMembershipClient;
import com.circleup.chat.client.HttpUserDirectoryClient;
import com.circleup.chat.dto.ChatDtos.ChatBroadcastEvent;
import com.circleup.chat.dto.ChatDtos.ConversationResponse;
import com.circleup.chat.dto.ChatDtos.MessagePageResponse;
import com.circleup.chat.dto.ChatDtos.MessageResponse;
import com.circleup.chat.dto.ChatDtos.ParticipantResponse;
import com.circleup.chat.dto.ChatDtos.PresenceResponse;
import com.circleup.chat.dto.ChatDtos.SendMessageRequest;
import com.circleup.chat.dto.ChatDtos.UserSearchResult;
import com.circleup.chat.entity.Conversation;
import com.circleup.chat.entity.ConversationParticipant;
import com.circleup.chat.entity.ConversationType;
import com.circleup.chat.entity.Message;
import com.circleup.chat.entity.MessageType;
import com.circleup.chat.repository.ConversationParticipantRepository;
import com.circleup.chat.repository.ConversationRepository;
import com.circleup.chat.repository.MessageRepository;
import com.circleup.chat.storage.ChatAttachmentStorage;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.time.Clock;
import java.time.Instant;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class ChatService {

	private static final int MAX_PAGE_SIZE = 100;

	private final ConversationRepository conversationRepository;
	private final ConversationParticipantRepository participantRepository;
	private final MessageRepository messageRepository;
	private final GroupMembershipClient groupMembershipClient;
	private final FriendshipClient friendshipClient;
	private final HttpUserDirectoryClient userDirectoryClient;
	private final ChatBroadcastPublisher broadcastPublisher;
	private final ChatPresenceService presenceService;
	private final ChatAttachmentValidator attachmentValidator;
	private final ChatAttachmentStorage attachmentStorage;
	private final Clock clock;

	@Autowired
	public ChatService(
			ConversationRepository conversationRepository,
			ConversationParticipantRepository participantRepository,
			MessageRepository messageRepository,
			GroupMembershipClient groupMembershipClient,
			FriendshipClient friendshipClient,
			HttpUserDirectoryClient userDirectoryClient,
			ChatBroadcastPublisher broadcastPublisher,
			ChatPresenceService presenceService,
			ChatAttachmentValidator attachmentValidator,
			ChatAttachmentStorage attachmentStorage
	) {
		this(conversationRepository, participantRepository, messageRepository,
				groupMembershipClient, friendshipClient, userDirectoryClient,
				broadcastPublisher, presenceService, attachmentValidator, attachmentStorage, Clock.systemUTC());
	}

	public ChatService(
			ConversationRepository conversationRepository,
			ConversationParticipantRepository participantRepository,
			MessageRepository messageRepository,
			GroupMembershipClient groupMembershipClient,
			FriendshipClient friendshipClient,
			HttpUserDirectoryClient userDirectoryClient,
			ChatBroadcastPublisher broadcastPublisher,
			Clock clock
	) {
		this(conversationRepository, participantRepository, messageRepository,
				groupMembershipClient, friendshipClient, userDirectoryClient,
				broadcastPublisher, null, null, null, clock);
	}

	public ChatService(
			ConversationRepository conversationRepository,
			ConversationParticipantRepository participantRepository,
			MessageRepository messageRepository,
			GroupMembershipClient groupMembershipClient,
			FriendshipClient friendshipClient,
			HttpUserDirectoryClient userDirectoryClient,
			ChatBroadcastPublisher broadcastPublisher,
			ChatPresenceService presenceService,
			Clock clock
	) {
		this(conversationRepository, participantRepository, messageRepository,
				groupMembershipClient, friendshipClient, userDirectoryClient,
				broadcastPublisher, presenceService, null, null, clock);
	}

	public ChatService(
			ConversationRepository conversationRepository,
			ConversationParticipantRepository participantRepository,
			MessageRepository messageRepository,
			GroupMembershipClient groupMembershipClient,
			FriendshipClient friendshipClient,
			HttpUserDirectoryClient userDirectoryClient,
			ChatBroadcastPublisher broadcastPublisher,
			ChatPresenceService presenceService,
			ChatAttachmentValidator attachmentValidator,
			ChatAttachmentStorage attachmentStorage,
			Clock clock
	) {
		this.conversationRepository = Objects.requireNonNull(conversationRepository);
		this.participantRepository = Objects.requireNonNull(participantRepository);
		this.messageRepository = Objects.requireNonNull(messageRepository);
		this.groupMembershipClient = Objects.requireNonNull(groupMembershipClient);
		this.friendshipClient = Objects.requireNonNull(friendshipClient);
		this.userDirectoryClient = Objects.requireNonNull(userDirectoryClient);
		this.broadcastPublisher = Objects.requireNonNull(broadcastPublisher);
		this.presenceService = presenceService;
		this.attachmentValidator = attachmentValidator;
		this.attachmentStorage = attachmentStorage;
		this.clock = Objects.requireNonNull(clock);
	}

	@Transactional
	public ConversationResponse getOrCreateDirectConversation(UUID callerId, UUID targetUserId) {
		if (callerId.equals(targetUserId)) {
			throw new IllegalArgumentException("Cannot create a direct conversation with yourself.");
		}
		if (!friendshipClient.areFriends(callerId, targetUserId)) {
			throw new AccessDeniedException("Direct messaging is only allowed between accepted friends.");
		}
		UUID first = callerId.toString().compareTo(targetUserId.toString()) < 0 ? callerId : targetUserId;
		UUID second = callerId.toString().compareTo(targetUserId.toString()) < 0 ? targetUserId : callerId;

		Optional<Conversation> existing = conversationRepository.findByDirectUserAAndDirectUserB(first, second);
		if (existing.isPresent()) {
			return toResponse(existing.get(), callerId);
		}

		Instant now = clock.instant();
		Conversation created = Conversation.createDirect(UUID.randomUUID(), first, second, callerId, now);
		conversationRepository.save(created);
		participantRepository.save(new ConversationParticipant(UUID.randomUUID(), created.getId(), first, now));
		participantRepository.save(new ConversationParticipant(UUID.randomUUID(), created.getId(), second, now));
		return toResponse(created, callerId);
	}

	@Transactional
	public ConversationResponse getOrCreateGroupConversation(UUID callerId, UUID groupId) {
		if (!groupMembershipClient.isGroupMember(groupId, callerId)) {
			throw new AccessDeniedException("You must be a member of this group to access its conversation.");
		}
		Instant now = clock.instant();
		Conversation conversation = conversationRepository.findByGroupId(groupId)
				.orElseGet(() -> conversationRepository.save(
						Conversation.createGroup(UUID.randomUUID(), groupId, callerId, now)
				));
		if (!participantRepository.existsByConversationIdAndUserId(conversation.getId(), callerId)) {
			participantRepository.save(new ConversationParticipant(UUID.randomUUID(), conversation.getId(), callerId, now));
		}
		return toResponse(conversation, callerId);
	}

	@Transactional(readOnly = true)
	public List<ConversationResponse> listMyConversations(UUID callerId) {
		List<UUID> ids = participantRepository.findByUserId(callerId).stream()
				.map(ConversationParticipant::getConversationId)
				.distinct()
				.toList();
		if (ids.isEmpty()) {
			return List.of();
		}
		return conversationRepository.findByIdInOrderByUpdatedAtDesc(ids).stream()
				.map(c -> toResponse(c, callerId))
				.toList();
	}

	@Transactional(readOnly = true)
	public ConversationResponse getConversationDetails(UUID callerId, UUID conversationId) {
		Conversation conversation = requireAuthorizedConversation(callerId, conversationId);
		return toResponse(conversation, callerId);
	}

	@Transactional(readOnly = true)
	public MessagePageResponse getMessages(UUID callerId, UUID conversationId, int page, int size) {
		requireAuthorizedConversation(callerId, conversationId);
		int safePage = Math.max(0, page);
		int safeSize = Math.min(Math.max(1, size), MAX_PAGE_SIZE);
		Page<Message> result = messageRepository.findByConversationIdOrderByCreatedAtDesc(
				conversationId, PageRequest.of(safePage, safeSize)
		);
		List<MessageResponse> items = result.getContent().stream().map(this::toMessageResponse).toList();
		return new MessagePageResponse(
				items,
				result.getNumber(),
				result.getSize(),
				result.getTotalElements(),
				result.getTotalPages(),
				result.hasNext()
		);
	}

	@Transactional
	public MessageResponse sendMessage(UUID callerId, UUID conversationId, SendMessageRequest request) {
		Conversation conversation = requireAuthorizedConversation(callerId, conversationId);
		MessageType type = request.messageType() != null ? request.messageType() : MessageType.TEXT;
		if (type == MessageType.SYSTEM) {
			throw new IllegalArgumentException("Clients cannot send SYSTEM messages.");
		}
		String content = request.content() != null ? request.content().trim() : "";
		if (type == MessageType.IMAGE) {
			if (request.attachmentMediaId() == null) {
				throw new IllegalArgumentException("Image messages must include attachmentMediaId.");
			}
			if (request.attachmentMimeType() != null && !request.attachmentMimeType().startsWith("image/")) {
				throw new IllegalArgumentException("Only image MIME types are allowed for image messages.");
			}
			if (content.isEmpty()) {
				content = request.attachmentFilename() != null && !request.attachmentFilename().isBlank()
						? request.attachmentFilename().trim()
						: "Image";
			}
		} else if (content.isEmpty()) {
			throw new IllegalArgumentException("Message content must not be blank.");
		}
		if (request.replyToMessageId() != null
				&& !messageRepository.existsByIdAndConversationId(request.replyToMessageId(), conversationId)) {
			throw new IllegalArgumentException("Replied-to message does not belong to this conversation.");
		}
		Instant now = clock.instant();
		Message entity = new Message(UUID.randomUUID(), conversationId, callerId, content, type, now);
		if (request.replyToMessageId() != null) {
			entity.setReplyToMessageId(request.replyToMessageId());
		}
		if (type == MessageType.IMAGE) {
			entity.setAttachment(
					request.attachmentMediaId(),
					request.attachmentMimeType(),
					request.attachmentSizeBytes(),
					request.attachmentFilename()
			);
		}
		Message message = messageRepository.save(entity);
		conversation.touch(now);
		conversationRepository.save(conversation);

		MessageResponse dto = toMessageResponse(message);
		broadcastPublisher.publish(new ChatBroadcastEvent(
				ChatBroadcastEvent.TYPE_MESSAGE_CREATED,
				conversationId,
				dto,
				callerId,
				null,
				now
		));
		return dto;
	}

	/**
	 * Uploads a validated private attachment directly into MinIO and persists a chat message.
	 * Verifies conversation membership / accepted friendship and server-side magic bytes.
	 */
	@Transactional
	public MessageResponse sendAttachmentMessage(
			UUID callerId,
			UUID conversationId,
			MultipartFile file,
			String caption,
			UUID replyToMessageId
	) {
		Conversation conversation = requireAuthorizedConversation(callerId, conversationId);
		if (attachmentValidator == null || attachmentStorage == null) {
			throw new IllegalStateException("Chat attachment storage is not available.");
		}
		if (replyToMessageId != null
				&& !messageRepository.existsByIdAndConversationId(replyToMessageId, conversationId)) {
			throw new IllegalArgumentException("Replied-to message does not belong to this conversation.");
		}
		ChatAttachmentValidator.ValidatedAttachment validated = attachmentValidator.validate(file);
		UUID messageId = UUID.randomUUID();
		String objectKey = "chat/" + conversationId + "/" + messageId + "-" + validated.filename().replaceAll("\\s+", "_");
		try (InputStream in = file.getInputStream()) {
			attachmentStorage.putObject(objectKey, in, validated.sizeBytes(), validated.contentType());
		} catch (IOException ex) {
			throw new IllegalArgumentException("Unable to read uploaded attachment.");
		}
		String safeCaption = (caption != null && !caption.trim().isEmpty())
				? caption.trim()
				: validated.filename();
		if (safeCaption.length() > 4000) {
			safeCaption = safeCaption.substring(0, 4000);
		}
		Instant now = clock.instant();
		Message entity = new Message(messageId, conversationId, callerId, safeCaption, validated.messageType(), now);
		entity.setPrivateAttachment(
				objectKey,
				validated.contentType(),
				validated.sizeBytes(),
				validated.filename(),
				validated.messageType().name()
		);
		if (replyToMessageId != null) {
			entity.setReplyToMessageId(replyToMessageId);
		}
		Message saved;
		try {
			saved = messageRepository.save(entity);
			conversation.touch(now);
			conversationRepository.save(conversation);
		} catch (RuntimeException ex) {
			attachmentStorage.deleteObjectQuietly(objectKey);
			throw ex;
		}
		MessageResponse dto = toMessageResponse(saved);
		broadcastPublisher.publish(new ChatBroadcastEvent(
				ChatBroadcastEvent.TYPE_MESSAGE_CREATED,
				conversationId,
				dto,
				callerId,
				null,
				now
		));
		return dto;
	}

	@Transactional(readOnly = true)
	public AttachmentDownload openAttachment(UUID callerId, UUID conversationId, UUID messageId) {
		requireAuthorizedConversation(callerId, conversationId);
		if (attachmentStorage == null) {
			throw new IllegalStateException("Chat attachment storage is not available.");
		}
		Message msg = messageRepository.findById(messageId)
				.filter(m -> conversationId.equals(m.getConversationId()))
				.orElseThrow(() -> new NoSuchElementException("Attachment message not found."));
		if (msg.getDeletedAt() != null || msg.getAttachmentObjectKey() == null) {
			throw new NoSuchElementException("Attachment is no longer available.");
		}
		InputStream stream = attachmentStorage.getObject(msg.getAttachmentObjectKey());
		String mime = msg.getAttachmentMimeType() != null ? msg.getAttachmentMimeType() : "application/octet-stream";
		String filename = msg.getAttachmentFilename() != null ? msg.getAttachmentFilename() : "attachment";
		boolean inlineSafe = mime.startsWith("image/") || mime.startsWith("video/") || mime.startsWith("audio/");
		return new AttachmentDownload(stream, mime, filename, inlineSafe);
	}

	@Transactional
	public MessageResponse deleteOwnMessage(UUID callerId, UUID conversationId, UUID messageId) {
		requireAuthorizedConversation(callerId, conversationId);
		Message msg = messageRepository.findById(messageId)
				.filter(m -> conversationId.equals(m.getConversationId()))
				.orElseThrow(() -> new NoSuchElementException("Message not found."));
		if (!callerId.equals(msg.getSenderId())) {
			throw new AccessDeniedException("You can only delete your own messages.");
		}
		String objectKey = msg.getAttachmentObjectKey();
		Instant now = clock.instant();
		msg.softDelete(now);
		Message saved = messageRepository.save(msg);
		if (objectKey != null && attachmentStorage != null) {
			attachmentStorage.deleteObjectQuietly(objectKey);
		}
		MessageResponse dto = toMessageResponse(saved);
		broadcastPublisher.publish(new ChatBroadcastEvent(
				ChatBroadcastEvent.TYPE_MESSAGE_DELETED,
				conversationId,
				dto,
				callerId,
				null,
				now
		));
		return dto;
	}

	@Transactional(readOnly = true)
	public List<MessageResponse> searchMessages(UUID callerId, UUID conversationId, String query) {
		requireAuthorizedConversation(callerId, conversationId);
		String trimmed = query != null ? query.trim() : "";
		if (trimmed.isEmpty()) {
			return List.of();
		}
		return messageRepository.searchInConversation(conversationId, trimmed, PageRequest.of(0, 50))
				.stream()
				.map(this::toMessageResponse)
				.toList();
	}

	@Transactional(readOnly = true)
	public List<MessageResponse> listSharedAttachments(UUID callerId, UUID conversationId) {
		requireAuthorizedConversation(callerId, conversationId);
		return messageRepository.findByConversationIdAndDeletedAtIsNullAndMessageTypeInOrderByCreatedAtDesc(
						conversationId,
						List.of(MessageType.IMAGE, MessageType.VIDEO, MessageType.AUDIO, MessageType.FILE)
				)
				.stream()
				.map(this::toMessageResponse)
				.toList();
	}

	public record AttachmentDownload(
			InputStream stream,
			String contentType,
			String filename,
			boolean inlineSafe
	) {}

	@Transactional
	public ParticipantResponse updateReadPosition(UUID callerId, UUID conversationId, UUID lastReadMessageId) {
		requireAuthorizedConversation(callerId, conversationId);
		if (!messageRepository.existsByIdAndConversationId(lastReadMessageId, conversationId)) {
			throw new NoSuchElementException("Message not found in this conversation.");
		}
		Instant now = clock.instant();
		ConversationParticipant participant = participantRepository
				.findByConversationIdAndUserId(conversationId, callerId)
				.orElseGet(() -> participantRepository.save(
						new ConversationParticipant(UUID.randomUUID(), conversationId, callerId, now)
				));
		participant.markRead(lastReadMessageId, now);
		ConversationParticipant saved = participantRepository.save(participant);

		broadcastPublisher.publish(new ChatBroadcastEvent(
				ChatBroadcastEvent.TYPE_READ_UPDATED,
				conversationId,
				null,
				callerId,
				lastReadMessageId,
				now
		));
		return toParticipantResponse(saved);
	}

	/**
	 * Broadcasts a typing indicator event only after verifying current group membership
	 * or accepted direct friendship (never trusts client-supplied membership).
	 */
	@Transactional(readOnly = true)
	public void publishTyping(UUID callerId, UUID conversationId, boolean typing) {
		requireAuthorizedConversation(callerId, conversationId);
		broadcastPublisher.publish(new ChatBroadcastEvent(
				ChatBroadcastEvent.TYPE_TYPING,
				conversationId,
				null,
				callerId,
				null,
				clock.instant(),
				typing
		));
	}

	public void heartbeatPresence(UUID callerId) {
		if (presenceService != null) {
			presenceService.markOnline(callerId);
		}
	}

	/**
	 * Returns online presence ONLY for accepted friends and fellow members of active
	 * group conversations the caller currently belongs to. Strangers are omitted.
	 */
	@Transactional(readOnly = true)
	public PresenceResponse getPresenceForCaller(UUID callerId, Collection<UUID> requestedUserIds) {
		if (requestedUserIds == null || requestedUserIds.isEmpty() || presenceService == null) {
			return new PresenceResponse(Map.of());
		}
		Set<UUID> fellowGroupMembers = collectVerifiedGroupPeerIds(callerId);
		Map<String, Boolean> result = new LinkedHashMap<>();
		for (UUID targetId : requestedUserIds) {
			if (targetId == null || targetId.equals(callerId)) {
				continue;
			}
			boolean allowed = fellowGroupMembers.contains(targetId);
			if (!allowed) {
				try {
					allowed = friendshipClient.areFriends(callerId, targetId);
				} catch (RuntimeException ex) {
					// Fail closed: omit presence if friendship verification fails.
					allowed = false;
				}
			}
			if (allowed) {
				result.put(targetId.toString(), presenceService.isOnline(targetId));
			}
		}
		return new PresenceResponse(result);
	}

	private Set<UUID> collectVerifiedGroupPeerIds(UUID callerId) {
		List<UUID> convIds = participantRepository.findByUserId(callerId).stream()
				.map(ConversationParticipant::getConversationId)
				.distinct()
				.toList();
		if (convIds.isEmpty()) {
			return Set.of();
		}
		return conversationRepository.findByIdInOrderByUpdatedAtDesc(convIds).stream()
				.filter(c -> c.getType() == ConversationType.GROUP && c.getGroupId() != null)
				.filter(c -> {
					try {
						return groupMembershipClient.isGroupMember(c.getGroupId(), callerId);
					} catch (RuntimeException ex) {
						return false;
					}
				})
				.flatMap(c -> participantRepository.findByConversationId(c.getId()).stream())
				.map(ConversationParticipant::getUserId)
				.filter(uid -> !uid.equals(callerId))
				.collect(Collectors.toSet());
	}

	public List<UserSearchResult> searchUsers(String query, int limit) {
		if (query == null || query.trim().length() < 2) {
			throw new IllegalArgumentException("Search query must be at least 2 characters.");
		}
		int safeLimit = Math.min(Math.max(1, limit), 25);
		return userDirectoryClient.searchUsers(query.trim(), safeLimit);
	}

	private Conversation requireAuthorizedConversation(UUID callerId, UUID conversationId) {
		Conversation conversation = conversationRepository.findById(conversationId)
				.orElseThrow(() -> new NoSuchElementException("Conversation not found."));
		if (conversation.getType() == ConversationType.GROUP) {
			if (!groupMembershipClient.isGroupMember(conversation.getGroupId(), callerId)) {
				throw new AccessDeniedException("You are not a member of this group conversation.");
			}
			return conversation;
		}
		if (!participantRepository.existsByConversationIdAndUserId(conversationId, callerId)) {
			throw new AccessDeniedException("You are not a participant in this conversation.");
		}
		UUID otherUserId = conversation.getDirectUserA().equals(callerId)
				? conversation.getDirectUserB()
				: conversation.getDirectUserA();
		if (!friendshipClient.areFriends(callerId, otherUserId)) {
			throw new AccessDeniedException("Direct messaging is only allowed between accepted friends.");
		}
		return conversation;
	}

	private ConversationResponse toResponse(Conversation conversation, UUID callerId) {
		List<ConversationParticipant> participantEntities = participantRepository.findByConversationId(conversation.getId());
		List<ParticipantResponse> participants = participantEntities.stream()
				.map(this::toParticipantResponse)
				.toList();
		MessageResponse lastMessage = messageRepository
				.findTopByConversationIdOrderByCreatedAtDesc(conversation.getId())
				.map(this::toMessageResponse)
				.orElse(null);
		long unreadCount = computeUnreadCount(conversation.getId(), callerId, participantEntities);
		return new ConversationResponse(
				conversation.getId(),
				conversation.getType(),
				conversation.getGroupId(),
				conversation.getCreatedBy(),
				conversation.getCreatedAt(),
				conversation.getUpdatedAt(),
				participants,
				lastMessage,
				unreadCount
		);
	}

	private long computeUnreadCount(
			UUID conversationId,
			UUID callerId,
			List<ConversationParticipant> participants
	) {
		if (callerId == null) {
			return 0L;
		}
		ConversationParticipant self = participants.stream()
				.filter(p -> callerId.equals(p.getUserId()))
				.findFirst()
				.orElse(null);
		if (self == null) {
			return 0L;
		}
		Instant after = null;
		if (self.getLastReadMessageId() != null) {
			after = messageRepository.findById(self.getLastReadMessageId())
					.map(Message::getCreatedAt)
					.orElse(self.getLastReadAt());
		} else {
			after = self.getLastReadAt();
		}
		if (after == null) {
			return messageRepository.countByConversationIdAndSenderIdNot(conversationId, callerId);
		}
		return messageRepository.countByConversationIdAndSenderIdNotAndCreatedAtAfter(conversationId, callerId, after);
	}

	private ParticipantResponse toParticipantResponse(ConversationParticipant p) {
		return new ParticipantResponse(p.getUserId(), p.getJoinedAt(), p.getLastReadMessageId(), p.getLastReadAt());
	}

	private MessageResponse toMessageResponse(Message m) {
		return new MessageResponse(
				m.getId(), m.getConversationId(), m.getSenderId(), m.getContent(),
				m.getMessageType(), m.getCreatedAt(), m.getEditedAt(), m.getDeletedAt(),
				m.getAttachmentMediaId(), m.getAttachmentMimeType(),
				m.getAttachmentSizeBytes(), m.getAttachmentFilename(),
				m.getReplyToMessageId(), m.getAttachmentCategory(),
				m.getAttachmentObjectKey() != null && m.getDeletedAt() == null
		);
	}
}
