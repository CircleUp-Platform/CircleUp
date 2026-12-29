package com.circleup.chat.service;

import com.circleup.chat.client.FriendshipClient;
import com.circleup.chat.client.FriendshipVerificationUnavailableException;
import com.circleup.chat.client.GroupMembershipClient;
import com.circleup.chat.client.HttpUserDirectoryClient;
import com.circleup.chat.dto.ChatDtos.ChatBroadcastEvent;
import com.circleup.chat.dto.ChatDtos.ConversationResponse;
import com.circleup.chat.dto.ChatDtos.MessagePageResponse;
import com.circleup.chat.dto.ChatDtos.MessageResponse;
import com.circleup.chat.dto.ChatDtos.SendMessageRequest;
import com.circleup.chat.entity.Conversation;
import com.circleup.chat.entity.ConversationParticipant;
import com.circleup.chat.entity.ConversationType;
import com.circleup.chat.entity.Message;
import com.circleup.chat.entity.MessageType;
import com.circleup.chat.repository.ConversationParticipantRepository;
import com.circleup.chat.repository.ConversationRepository;
import com.circleup.chat.repository.MessageRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.AccessDeniedException;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ChatServiceTest {

	private static final Instant NOW = Instant.parse("2026-12-28T16:00:00Z");

	private ConversationRepository conversationRepo;
	private ConversationParticipantRepository participantRepo;
	private MessageRepository messageRepo;
	private GroupMembershipClient groupClient;
	private FriendshipClient friendshipClient;
	private HttpUserDirectoryClient userClient;
	private ChatBroadcastPublisher publisher;
	private ChatService service;

	private UUID alice;
	private UUID bob;
	private UUID outsider;
	private UUID groupId;

	@BeforeEach
	void setUp() {
		conversationRepo = mock(ConversationRepository.class);
		participantRepo = mock(ConversationParticipantRepository.class);
		messageRepo = mock(MessageRepository.class);
		groupClient = mock(GroupMembershipClient.class);
		friendshipClient = mock(FriendshipClient.class);
		userClient = mock(HttpUserDirectoryClient.class);
		publisher = mock(ChatBroadcastPublisher.class);
		service = new ChatService(
				conversationRepo, participantRepo, messageRepo,
				groupClient, friendshipClient, userClient, publisher,
				Clock.fixed(NOW, ZoneOffset.UTC)
		);
		alice = UUID.fromString("00000000-0000-0000-0000-000000000001");
		bob = UUID.fromString("00000000-0000-0000-0000-000000000002");
		outsider = UUID.fromString("00000000-0000-0000-0000-000000000003");
		groupId = UUID.randomUUID();
		when(friendshipClient.areFriends(alice, bob)).thenReturn(true);
		when(friendshipClient.areFriends(bob, alice)).thenReturn(true);
	}

	@Test
	void createsDirectConversationAndPreventsDuplicates() {
		when(conversationRepo.findByDirectUserAAndDirectUserB(alice, bob)).thenReturn(Optional.empty());
		when(conversationRepo.save(any(Conversation.class))).thenAnswer(inv -> inv.getArgument(0));
		when(participantRepo.findByConversationId(any())).thenReturn(List.of());
		when(messageRepo.findTopByConversationIdOrderByCreatedAtDesc(any())).thenReturn(Optional.empty());

		ConversationResponse created = service.getOrCreateDirectConversation(alice, bob);
		assertEquals(ConversationType.DIRECT, created.type());

		// Reverse order returns existing canonical conversation without creating a second one
		Conversation existing = Conversation.createDirect(created.conversationId(), alice, bob, alice, NOW);
		when(conversationRepo.findByDirectUserAAndDirectUserB(alice, bob)).thenReturn(Optional.of(existing));
		ConversationResponse reused = service.getOrCreateDirectConversation(bob, alice);
		assertEquals(created.conversationId(), reused.conversationId());
	}

	@Test
	void rejectsDirectConversationWithSelf() {
		assertThrows(IllegalArgumentException.class, () -> service.getOrCreateDirectConversation(alice, alice));
	}

	@Test
	void rejectsDirectConversationForNonFriendsAndPendingAndUnavailable() {
		when(friendshipClient.areFriends(alice, outsider)).thenReturn(false);
		assertThrows(AccessDeniedException.class, () -> service.getOrCreateDirectConversation(alice, outsider));
		verify(conversationRepo, never()).save(any());

		// Existing direct conversation ID cannot bypass friendship revocation
		Conversation conv = Conversation.createDirect(UUID.randomUUID(), alice, outsider, alice, NOW);
		when(conversationRepo.findById(conv.getId())).thenReturn(Optional.of(conv));
		when(participantRepo.existsByConversationIdAndUserId(conv.getId(), alice)).thenReturn(true);
		assertThrows(AccessDeniedException.class, () -> service.getConversationDetails(alice, conv.getId()));
		assertThrows(AccessDeniedException.class, () -> service.getMessages(alice, conv.getId(), 0, 10));
		assertThrows(AccessDeniedException.class,
				() -> service.sendMessage(alice, conv.getId(), new SendMessageRequest("Hi", MessageType.TEXT)));

		// User Service unavailable fails closed
		when(friendshipClient.areFriends(alice, bob))
				.thenThrow(new FriendshipVerificationUnavailableException("down"));
		assertThrows(FriendshipVerificationUnavailableException.class,
				() -> service.getOrCreateDirectConversation(alice, bob));
	}

	@Test
	void groupChatUsesMembershipNotFriendship() {
		when(groupClient.isGroupMember(groupId, outsider)).thenReturn(true);
		when(conversationRepo.findByGroupId(groupId)).thenReturn(Optional.empty());
		when(conversationRepo.save(any(Conversation.class))).thenAnswer(inv -> inv.getArgument(0));
		when(participantRepo.existsByConversationIdAndUserId(any(), any())).thenReturn(false);
		when(participantRepo.findByConversationId(any())).thenReturn(List.of());
		when(messageRepo.findTopByConversationIdOrderByCreatedAtDesc(any())).thenReturn(Optional.empty());

		ConversationResponse conv = service.getOrCreateGroupConversation(outsider, groupId);
		assertEquals(ConversationType.GROUP, conv.type());
		verify(friendshipClient, never()).areFriends(any(), any());
	}

	@Test
	void enforcesGroupMembershipOnGroupConversationAccess() {
		when(groupClient.isGroupMember(groupId, outsider)).thenReturn(false);
		assertThrows(AccessDeniedException.class, () -> service.getOrCreateGroupConversation(outsider, groupId));

		when(groupClient.isGroupMember(groupId, alice)).thenReturn(true);
		when(conversationRepo.findByGroupId(groupId)).thenReturn(Optional.empty());
		when(conversationRepo.save(any(Conversation.class))).thenAnswer(inv -> inv.getArgument(0));
		when(participantRepo.existsByConversationIdAndUserId(any(), any())).thenReturn(false);
		when(participantRepo.findByConversationId(any())).thenReturn(List.of());
		when(messageRepo.findTopByConversationIdOrderByCreatedAtDesc(any())).thenReturn(Optional.empty());

		ConversationResponse groupConv = service.getOrCreateGroupConversation(alice, groupId);
		assertEquals(ConversationType.GROUP, groupConv.type());
		assertEquals(groupId, groupConv.groupId());
	}

	@Test
	void persistsMessageAndBroadcastsEvent() {
		Conversation conv = Conversation.createDirect(UUID.randomUUID(), alice, bob, alice, NOW);
		when(conversationRepo.findById(conv.getId())).thenReturn(Optional.of(conv));
		when(participantRepo.existsByConversationIdAndUserId(conv.getId(), alice)).thenReturn(true);
		when(messageRepo.save(any(Message.class))).thenAnswer(inv -> inv.getArgument(0));

		MessageResponse sent = service.sendMessage(alice, conv.getId(), new SendMessageRequest("  Hello Bob!  ", null));
		assertEquals("Hello Bob!", sent.content());
		assertEquals(alice, sent.senderId());
		assertEquals(MessageType.TEXT, sent.messageType());
		verify(publisher).publish(any(ChatBroadcastEvent.class));
	}

	@Test
	void rejectsUnauthorizedMessageSendAndSystemType() {
		Conversation conv = Conversation.createDirect(UUID.randomUUID(), alice, bob, alice, NOW);
		when(conversationRepo.findById(conv.getId())).thenReturn(Optional.of(conv));
		when(participantRepo.existsByConversationIdAndUserId(conv.getId(), outsider)).thenReturn(false);

		assertThrows(AccessDeniedException.class,
				() -> service.sendMessage(outsider, conv.getId(), new SendMessageRequest("Hi", MessageType.TEXT)));
		verify(publisher, never()).publish(any());

		when(participantRepo.existsByConversationIdAndUserId(conv.getId(), alice)).thenReturn(true);
		assertThrows(IllegalArgumentException.class,
				() -> service.sendMessage(alice, conv.getId(), new SendMessageRequest("Spoof", MessageType.SYSTEM)));
	}

	@Test
	void returnsPaginatedMessageHistory() {
		Conversation conv = Conversation.createDirect(UUID.randomUUID(), alice, bob, alice, NOW);
		Message m1 = new Message(UUID.randomUUID(), conv.getId(), alice, "One", MessageType.TEXT, NOW);
		Message m2 = new Message(UUID.randomUUID(), conv.getId(), bob, "Two", MessageType.TEXT, NOW.plusSeconds(5));
		when(conversationRepo.findById(conv.getId())).thenReturn(Optional.of(conv));
		when(participantRepo.existsByConversationIdAndUserId(conv.getId(), alice)).thenReturn(true);
		when(messageRepo.findByConversationIdOrderByCreatedAtDesc(conv.getId(), PageRequest.of(0, 2)))
				.thenReturn(new PageImpl<>(List.of(m2, m1), PageRequest.of(0, 2), 5));

		MessagePageResponse page = service.getMessages(alice, conv.getId(), 0, 2);
		assertEquals(2, page.items().size());
		assertEquals(5, page.totalElements());
		assertTrue(page.hasNext());
	}

	@Test
	void updatesReadPositionAndBroadcasts() {
		Conversation conv = Conversation.createDirect(UUID.randomUUID(), alice, bob, alice, NOW);
		UUID msgId = UUID.randomUUID();
		ConversationParticipant p = new ConversationParticipant(UUID.randomUUID(), conv.getId(), bob, NOW);
		when(conversationRepo.findById(conv.getId())).thenReturn(Optional.of(conv));
		when(participantRepo.existsByConversationIdAndUserId(conv.getId(), bob)).thenReturn(true);
		when(messageRepo.existsByIdAndConversationId(msgId, conv.getId())).thenReturn(true);
		when(participantRepo.findByConversationIdAndUserId(conv.getId(), bob)).thenReturn(Optional.of(p));
		when(participantRepo.save(any(ConversationParticipant.class))).thenAnswer(inv -> inv.getArgument(0));

		var res = service.updateReadPosition(bob, conv.getId(), msgId);
		assertEquals(msgId, res.lastReadMessageId());
		verify(publisher).publish(any(ChatBroadcastEvent.class));
	}

	@Test
	void enforcesGroupMembershipOnTypingAndRestrictsPresenceToFriendsAndGroupMembers() {
		Conversation groupConv = Conversation.createGroup(UUID.randomUUID(), groupId, alice, NOW);
		when(conversationRepo.findById(groupConv.getId())).thenReturn(Optional.of(groupConv));
		when(groupClient.isGroupMember(groupId, outsider)).thenReturn(false);
		when(groupClient.isGroupMember(groupId, alice)).thenReturn(true);

		assertThrows(AccessDeniedException.class, () -> service.publishTyping(outsider, groupConv.getId(), true));
		verify(publisher, never()).publish(any());

		service.publishTyping(alice, groupConv.getId(), true);
		verify(publisher).publish(any(ChatBroadcastEvent.class));

		ChatPresenceService presence = mock(ChatPresenceService.class);
		ChatService presenceService = new ChatService(
				conversationRepo, participantRepo, messageRepo,
				groupClient, friendshipClient, userClient, publisher, presence,
				Clock.fixed(NOW, ZoneOffset.UTC));
		when(presence.isOnline(bob)).thenReturn(true);
		when(presence.isOnline(outsider)).thenReturn(true);
		when(friendshipClient.areFriends(alice, bob)).thenReturn(true);
		when(friendshipClient.areFriends(alice, outsider)).thenReturn(false);
		when(participantRepo.findByUserId(alice)).thenReturn(List.of());

		var res = presenceService.getPresenceForCaller(alice, List.of(bob, outsider));
		assertEquals(Boolean.TRUE, res.online().get(bob.toString()));
		assertTrue(!res.online().containsKey(outsider.toString()));
	}

	@Test
	void computesAccurateUnreadCountExcludingOwnMessages() {
		Conversation conv = Conversation.createDirect(UUID.randomUUID(), alice, bob, alice, NOW);
		ConversationParticipant p = new ConversationParticipant(UUID.randomUUID(), conv.getId(), alice, NOW);
		when(participantRepo.findByUserId(alice)).thenReturn(List.of(p));
		when(conversationRepo.findByIdInOrderByUpdatedAtDesc(List.of(conv.getId()))).thenReturn(List.of(conv));
		when(participantRepo.findByConversationIdIn(List.of(conv.getId()))).thenReturn(List.of(p));
		when(messageRepo.findTopByConversationIdOrderByCreatedAtDesc(conv.getId())).thenReturn(Optional.empty());
		when(messageRepo.countByConversationIdAndSenderIdNot(conv.getId(), alice)).thenReturn(3L);

		List<ConversationResponse> list = service.listMyConversations(alice);
		assertEquals(1, list.size());
		assertEquals(3L, list.get(0).unreadCount());
	}
}
