package com.circleup.chat.service;

import com.circleup.chat.client.FriendshipClient;
import com.circleup.chat.client.GroupMembershipClient;
import com.circleup.chat.client.HttpUserDirectoryClient;
import com.circleup.chat.dto.ChatDtos.ChatBroadcastEvent;
import com.circleup.chat.dto.ChatDtos.ConversationPreferencesRequest;
import com.circleup.chat.dto.ChatDtos.ConversationResponse;
import com.circleup.chat.dto.ChatDtos.ForwardRequest;
import com.circleup.chat.dto.ChatDtos.MessageInfoResponse;
import com.circleup.chat.dto.ChatDtos.MessagePageResponse;
import com.circleup.chat.dto.ChatDtos.MessageResponse;
import com.circleup.chat.dto.ChatDtos.ParticipantReadStatus;
import com.circleup.chat.dto.ChatDtos.ParticipantResponse;
import com.circleup.chat.dto.ChatDtos.PresenceResponse;
import com.circleup.chat.dto.ChatDtos.ReactionSummary;
import com.circleup.chat.dto.ChatDtos.SendMessageRequest;
import com.circleup.chat.dto.ChatDtos.UserSearchResult;
import com.circleup.chat.entity.Conversation;
import com.circleup.chat.entity.ConversationParticipant;
import com.circleup.chat.entity.ConversationType;
import com.circleup.chat.entity.Message;
import com.circleup.chat.entity.MessageHidden;
import com.circleup.chat.entity.MessageReaction;
import com.circleup.chat.entity.MessageStar;
import com.circleup.chat.entity.MessageType;
import com.circleup.chat.repository.ConversationParticipantRepository;
import com.circleup.chat.repository.ConversationRepository;
import com.circleup.chat.repository.MessageHiddenRepository;
import com.circleup.chat.repository.MessageReactionRepository;
import com.circleup.chat.repository.MessageRepository;
import com.circleup.chat.repository.MessageStarRepository;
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
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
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
	private static final Duration EDIT_WINDOW = Duration.ofMinutes(15);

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
	private final MessageReactionRepository reactionRepository;
	private final MessageStarRepository starRepository;
	private final MessageHiddenRepository hiddenRepository;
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
			ChatAttachmentStorage attachmentStorage,
			MessageReactionRepository reactionRepository,
			MessageStarRepository starRepository,
			MessageHiddenRepository hiddenRepository
	) {
		this(conversationRepository, participantRepository, messageRepository,
				groupMembershipClient, friendshipClient, userDirectoryClient,
				broadcastPublisher, presenceService, attachmentValidator, attachmentStorage,
				reactionRepository, starRepository, hiddenRepository, Clock.systemUTC());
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
				broadcastPublisher, null, null, null, null, null, null, clock);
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
				broadcastPublisher, presenceService, null, null, null, null, null, clock);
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
			MessageReactionRepository reactionRepository,
			MessageStarRepository starRepository,
			MessageHiddenRepository hiddenRepository,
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
		this.reactionRepository = reactionRepository;
		this.starRepository = starRepository;
		this.hiddenRepository = hiddenRepository;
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
		List<Conversation> conversations = conversationRepository.findByIdInOrderByUpdatedAtDesc(ids);
		Map<UUID, List<ConversationParticipant>> participantsByConv = participantRepository
				.findByConversationIdIn(ids).stream()
				.collect(Collectors.groupingBy(ConversationParticipant::getConversationId));
		return conversations.stream()
				.map(c -> toResponse(c, callerId, participantsByConv.getOrDefault(c.getId(), List.of())))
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
		List<Message> pageContent = result.getContent();
		List<UUID> msgIds = pageContent.stream().map(Message::getId).toList();
		Set<UUID> hiddenIds = (hiddenRepository != null && !msgIds.isEmpty())
				? hiddenRepository.findByMessageIdInAndUserId(msgIds, callerId).stream()
						.map(MessageHidden::getMessageId).collect(Collectors.toSet())
				: Set.of();
		List<Message> visible = pageContent.stream().filter(m -> !hiddenIds.contains(m.getId())).toList();
		List<UUID> visibleIds = visible.stream().map(Message::getId).toList();
		Set<UUID> starredIds = (starRepository != null && !visibleIds.isEmpty())
				? starRepository.findByMessageIdInAndUserId(visibleIds, callerId).stream()
						.map(MessageStar::getMessageId).collect(Collectors.toSet())
				: Set.of();
		Map<UUID, List<MessageReaction>> reactionsByMsg = (reactionRepository != null && !visibleIds.isEmpty())
				? reactionRepository.findByMessageIdIn(visibleIds).stream()
						.collect(Collectors.groupingBy(MessageReaction::getMessageId))
				: Map.of();
		List<MessageResponse> items = visible.stream()
				.map(m -> toMessageResponse(m, callerId, starredIds.contains(m.getId()),
						reactionsByMsg.getOrDefault(m.getId(), List.of())))
				.toList();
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

	@Transactional
	public MessageResponse editOwnMessage(UUID callerId, UUID conversationId, UUID messageId, String newContent) {
		requireAuthorizedConversation(callerId, conversationId);
		Message msg = messageRepository.findById(messageId)
				.filter(m -> conversationId.equals(m.getConversationId()))
				.orElseThrow(() -> new NoSuchElementException("Message not found."));
		if (!callerId.equals(msg.getSenderId())) {
			throw new AccessDeniedException("You can only edit your own messages.");
		}
		if (msg.getDeletedAt() != null) {
			throw new IllegalArgumentException("Cannot edit a deleted message.");
		}
		if (msg.getMessageType() != MessageType.TEXT) {
			throw new IllegalArgumentException("Only text messages can be edited.");
		}
		Instant now = clock.instant();
		if (Duration.between(msg.getCreatedAt(), now).compareTo(EDIT_WINDOW) > 0) {
			throw new IllegalArgumentException("Messages can only be edited within 15 minutes of sending.");
		}
		String trimmed = newContent != null ? newContent.trim() : "";
		if (trimmed.isEmpty() || trimmed.length() > 4000) {
			throw new IllegalArgumentException("Edited message must be between 1 and 4000 characters.");
		}
		msg.edit(trimmed, now);
		Message saved = messageRepository.save(msg);
		MessageResponse dto = toEnrichedMessage(saved, callerId);
		broadcastPublisher.publish(new ChatBroadcastEvent(
				ChatBroadcastEvent.TYPE_MESSAGE_UPDATED, conversationId, dto, callerId, null, now));
		return dto;
	}

	@Transactional
	public void hideMessageForMe(UUID callerId, UUID conversationId, UUID messageId) {
		requireAuthorizedConversation(callerId, conversationId);
		if (!messageRepository.existsByIdAndConversationId(messageId, conversationId)) {
			throw new NoSuchElementException("Message not found.");
		}
		if (hiddenRepository != null && !hiddenRepository.existsByMessageIdAndUserId(messageId, callerId)) {
			hiddenRepository.save(new MessageHidden(UUID.randomUUID(), messageId, callerId, clock.instant()));
		}
	}

	@Transactional
	public MessageResponse toggleReaction(UUID callerId, UUID conversationId, UUID messageId, String emoji) {
		requireAuthorizedConversation(callerId, conversationId);
		Message msg = messageRepository.findById(messageId)
				.filter(m -> conversationId.equals(m.getConversationId()))
				.orElseThrow(() -> new NoSuchElementException("Message not found."));
		if (msg.getDeletedAt() != null) {
			throw new IllegalArgumentException("Cannot react to a deleted message.");
		}
		String clean = emoji != null ? emoji.trim() : "";
		if (clean.isEmpty() || clean.length() > 16) {
			throw new IllegalArgumentException("Emoji must be 1 to 16 characters.");
		}
		if (reactionRepository != null) {
			Optional<MessageReaction> existing = reactionRepository.findByMessageIdAndUserIdAndEmoji(messageId, callerId, clean);
			if (existing.isPresent()) {
				reactionRepository.delete(existing.get());
			} else {
				reactionRepository.save(new MessageReaction(UUID.randomUUID(), messageId, callerId, clean, clock.instant()));
			}
		}
		MessageResponse dto = toEnrichedMessage(msg, callerId);
		broadcastPublisher.publish(new ChatBroadcastEvent(
				ChatBroadcastEvent.TYPE_MESSAGE_UPDATED, conversationId, dto, callerId, null, clock.instant()));
		return dto;
	}

	@Transactional
	public MessageResponse toggleStar(UUID callerId, UUID conversationId, UUID messageId) {
		requireAuthorizedConversation(callerId, conversationId);
		Message msg = messageRepository.findById(messageId)
				.filter(m -> conversationId.equals(m.getConversationId()))
				.orElseThrow(() -> new NoSuchElementException("Message not found."));
		if (starRepository != null) {
			Optional<MessageStar> existing = starRepository.findByMessageIdAndUserId(messageId, callerId);
			if (existing.isPresent()) {
				starRepository.delete(existing.get());
			} else {
				starRepository.save(new MessageStar(UUID.randomUUID(), messageId, callerId, clock.instant()));
			}
		}
		return toEnrichedMessage(msg, callerId);
	}

	@Transactional
	public MessageResponse togglePinMessage(UUID callerId, UUID conversationId, UUID messageId) {
		requireAuthorizedConversation(callerId, conversationId);
		Message msg = messageRepository.findById(messageId)
				.filter(m -> conversationId.equals(m.getConversationId()))
				.orElseThrow(() -> new NoSuchElementException("Message not found."));
		if (msg.getDeletedAt() != null) {
			throw new IllegalArgumentException("Cannot pin a deleted message.");
		}
		Instant now = clock.instant();
		msg.togglePin(callerId, now);
		Message saved = messageRepository.save(msg);
		MessageResponse dto = toEnrichedMessage(saved, callerId);
		broadcastPublisher.publish(new ChatBroadcastEvent(
				ChatBroadcastEvent.TYPE_MESSAGE_UPDATED, conversationId, dto, callerId, null, now));
		return dto;
	}

	@Transactional(readOnly = true)
	public MessageInfoResponse getMessageInfo(UUID callerId, UUID conversationId, UUID messageId) {
		requireAuthorizedConversation(callerId, conversationId);
		Message msg = messageRepository.findById(messageId)
				.filter(m -> conversationId.equals(m.getConversationId()))
				.orElseThrow(() -> new NoSuchElementException("Message not found."));
		List<ParticipantReadStatus> statuses = participantRepository.findByConversationId(conversationId).stream()
				.filter(p -> !p.getUserId().equals(msg.getSenderId()))
				.map(p -> {
					boolean read = p.getLastReadAt() != null && !p.getLastReadAt().isBefore(msg.getCreatedAt());
					return new ParticipantReadStatus(p.getUserId(), read, read ? p.getLastReadAt() : null);
				})
				.toList();
		return new MessageInfoResponse(msg.getId(), msg.getCreatedAt(), msg.getEditedAt(), statuses);
	}

	@Transactional
	public ConversationResponse updatePreferences(UUID callerId, UUID conversationId, ConversationPreferencesRequest req) {
		Conversation conversation = requireAuthorizedConversation(callerId, conversationId);
		ConversationParticipant self = participantRepository.findByConversationIdAndUserId(conversationId, callerId)
				.orElseGet(() -> participantRepository.save(
						new ConversationParticipant(UUID.randomUUID(), conversationId, callerId, clock.instant())
				));
		if (req.muted() != null) self.setMuted(req.muted());
		if (req.pinned() != null) self.setPinned(req.pinned());
		participantRepository.save(self);
		return toResponse(conversation, callerId);
	}

	/**
	 * Forwards one or many messages to multiple authorized target conversations.
	 * Copies real MinIO attachment objects under each target conversation prefix so
	 * every copy has its own independent access check.
	 */
	@Transactional
	public List<MessageResponse> forwardMessages(UUID callerId, ForwardRequest req) {
		if (req.messageIds().isEmpty() || req.targetConversationIds().isEmpty()) {
			throw new IllegalArgumentException("Select at least one message and one destination chat.");
		}
		List<Conversation> targets = new ArrayList<>();
		for (UUID targetId : req.targetConversationIds().stream().distinct().toList()) {
			targets.add(requireAuthorizedConversation(callerId, targetId));
		}
		List<Message> sources = new ArrayList<>();
		for (UUID msgId : req.messageIds().stream().distinct().toList()) {
			Message src = messageRepository.findById(msgId)
					.orElseThrow(() -> new NoSuchElementException("Message not found."));
			requireAuthorizedConversation(callerId, src.getConversationId());
			if (src.getDeletedAt() != null) {
				throw new IllegalArgumentException("Deleted messages cannot be forwarded.");
			}
			sources.add(src);
		}
		List<MessageResponse> created = new ArrayList<>();
		Instant now = clock.instant();
		for (Conversation target : targets) {
			for (Message src : sources) {
				UUID newId = UUID.randomUUID();
				Message copy = new Message(newId, target.getId(), callerId, src.getContent(), src.getMessageType(), now);
				copy.setForwarded(true);
				if (src.getAttachmentObjectKey() != null && attachmentStorage != null) {
					String safeName = (src.getAttachmentFilename() != null ? src.getAttachmentFilename() : "attachment")
							.replaceAll("\\s+", "_");
					String newKey = "chat/" + target.getId() + "/" + newId + "-" + safeName;
					attachmentStorage.copyObject(src.getAttachmentObjectKey(), newKey);
					copy.setPrivateAttachment(newKey, src.getAttachmentMimeType(), src.getAttachmentSizeBytes(),
							src.getAttachmentFilename(), src.getAttachmentCategory());
				} else if (src.getAttachmentMediaId() != null) {
					copy.setAttachment(src.getAttachmentMediaId(), src.getAttachmentMimeType(),
							src.getAttachmentSizeBytes(), src.getAttachmentFilename());
				}
				Message saved = messageRepository.save(copy);
				target.touch(now);
				conversationRepository.save(target);
				MessageResponse dto = toMessageResponse(saved);
				created.add(dto);
				broadcastPublisher.publish(new ChatBroadcastEvent(
						ChatBroadcastEvent.TYPE_MESSAGE_CREATED, target.getId(), dto, callerId, null, now));
			}
		}
		return created;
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
		return toResponse(conversation, callerId, participantRepository.findByConversationId(conversation.getId()));
	}

	private ConversationResponse toResponse(
			Conversation conversation,
			UUID callerId,
			List<ConversationParticipant> participantEntities
	) {
		List<ParticipantResponse> participants = participantEntities.stream()
				.map(this::toParticipantResponse)
				.toList();
		MessageResponse lastMessage = messageRepository
				.findTopByConversationIdOrderByCreatedAtDesc(conversation.getId())
				.map(this::toMessageResponse)
				.orElse(null);
		long unreadCount = computeUnreadCount(conversation.getId(), callerId, participantEntities);
		ConversationParticipant self = participantEntities.stream()
				.filter(p -> callerId != null && callerId.equals(p.getUserId()))
				.findFirst().orElse(null);
		return new ConversationResponse(
				conversation.getId(),
				conversation.getType(),
				conversation.getGroupId(),
				conversation.getCreatedBy(),
				conversation.getCreatedAt(),
				conversation.getUpdatedAt(),
				participants,
				lastMessage,
				unreadCount,
				self != null && self.isMuted(),
				self != null && self.isPinned()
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

	private MessageResponse toEnrichedMessage(Message m, UUID callerId) {
		boolean starred = starRepository != null && callerId != null
				&& starRepository.existsByMessageIdAndUserId(m.getId(), callerId);
		List<MessageReaction> reactions = reactionRepository != null
				? reactionRepository.findByMessageId(m.getId())
				: List.of();
		return toMessageResponse(m, callerId, starred, reactions);
	}

	private MessageResponse toMessageResponse(Message m) {
		return toMessageResponse(m, null, false, List.of());
	}

	private MessageResponse toMessageResponse(Message m, UUID callerId, boolean starredByMe, List<MessageReaction> reactions) {
		List<ReactionSummary> summaries = reactions.stream()
				.collect(Collectors.groupingBy(MessageReaction::getEmoji, LinkedHashMap::new, Collectors.toList()))
				.entrySet().stream()
				.map(e -> new ReactionSummary(
						e.getKey(),
						e.getValue().size(),
						callerId != null && e.getValue().stream().anyMatch(r -> callerId.equals(r.getUserId()))
				))
				.toList();
		return new MessageResponse(
				m.getId(), m.getConversationId(), m.getSenderId(), m.getContent(),
				m.getMessageType(), m.getCreatedAt(), m.getEditedAt(), m.getDeletedAt(),
				m.getAttachmentMediaId(), m.getAttachmentMimeType(),
				m.getAttachmentSizeBytes(), m.getAttachmentFilename(),
				m.getReplyToMessageId(), m.getAttachmentCategory(),
				m.getAttachmentObjectKey() != null && m.getDeletedAt() == null,
				m.isForwarded(), m.isPinned(), starredByMe, summaries
		);
	}
}
