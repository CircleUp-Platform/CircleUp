package com.circleup.chat.service;

import com.circleup.chat.client.FriendshipClient;
import com.circleup.chat.client.GroupMembershipClient;
import com.circleup.chat.client.HttpUserDirectoryClient;
import com.circleup.chat.dto.ChatDtos.ChatBroadcastEvent;
import com.circleup.chat.dto.ChatDtos.ConversationResponse;
import com.circleup.chat.dto.ChatDtos.MessagePageResponse;
import com.circleup.chat.dto.ChatDtos.MessageResponse;
import com.circleup.chat.dto.ChatDtos.ParticipantResponse;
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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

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
	private final Clock clock;

	@Autowired
	public ChatService(
			ConversationRepository conversationRepository,
			ConversationParticipantRepository participantRepository,
			MessageRepository messageRepository,
			GroupMembershipClient groupMembershipClient,
			FriendshipClient friendshipClient,
			HttpUserDirectoryClient userDirectoryClient,
			ChatBroadcastPublisher broadcastPublisher
	) {
		this(conversationRepository, participantRepository, messageRepository,
				groupMembershipClient, friendshipClient, userDirectoryClient, broadcastPublisher, Clock.systemUTC());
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
		this.conversationRepository = Objects.requireNonNull(conversationRepository);
		this.participantRepository = Objects.requireNonNull(participantRepository);
		this.messageRepository = Objects.requireNonNull(messageRepository);
		this.groupMembershipClient = Objects.requireNonNull(groupMembershipClient);
		this.friendshipClient = Objects.requireNonNull(friendshipClient);
		this.userDirectoryClient = Objects.requireNonNull(userDirectoryClient);
		this.broadcastPublisher = Objects.requireNonNull(broadcastPublisher);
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
			return toResponse(existing.get());
		}

		Instant now = clock.instant();
		Conversation created = Conversation.createDirect(UUID.randomUUID(), first, second, callerId, now);
		conversationRepository.save(created);
		participantRepository.save(new ConversationParticipant(UUID.randomUUID(), created.getId(), first, now));
		participantRepository.save(new ConversationParticipant(UUID.randomUUID(), created.getId(), second, now));
		return toResponse(created);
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
		return toResponse(conversation);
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
				.map(this::toResponse)
				.toList();
	}

	@Transactional(readOnly = true)
	public ConversationResponse getConversationDetails(UUID callerId, UUID conversationId) {
		Conversation conversation = requireAuthorizedConversation(callerId, conversationId);
		return toResponse(conversation);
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
		String content = request.content() != null ? request.content().trim() : "";
		if (content.isEmpty()) {
			throw new IllegalArgumentException("Message content must not be blank.");
		}
		MessageType type = request.messageType() != null ? request.messageType() : MessageType.TEXT;
		if (type == MessageType.SYSTEM) {
			throw new IllegalArgumentException("Clients cannot send SYSTEM messages.");
		}
		Instant now = clock.instant();
		Message message = messageRepository.save(new Message(
				UUID.randomUUID(), conversationId, callerId, content, type, now
		));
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

	private ConversationResponse toResponse(Conversation conversation) {
		List<ParticipantResponse> participants = participantRepository.findByConversationId(conversation.getId())
				.stream().map(this::toParticipantResponse).toList();
		MessageResponse lastMessage = messageRepository
				.findTopByConversationIdOrderByCreatedAtDesc(conversation.getId())
				.map(this::toMessageResponse)
				.orElse(null);
		return new ConversationResponse(
				conversation.getId(),
				conversation.getType(),
				conversation.getGroupId(),
				conversation.getCreatedBy(),
				conversation.getCreatedAt(),
				conversation.getUpdatedAt(),
				participants,
				lastMessage
		);
	}

	private ParticipantResponse toParticipantResponse(ConversationParticipant p) {
		return new ParticipantResponse(p.getUserId(), p.getJoinedAt(), p.getLastReadMessageId(), p.getLastReadAt());
	}

	private MessageResponse toMessageResponse(Message m) {
		return new MessageResponse(
				m.getId(), m.getConversationId(), m.getSenderId(), m.getContent(),
				m.getMessageType(), m.getCreatedAt(), m.getEditedAt(), m.getDeletedAt()
		);
	}
}
