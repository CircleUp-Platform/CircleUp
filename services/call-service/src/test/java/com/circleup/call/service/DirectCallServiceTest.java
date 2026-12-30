package com.circleup.call.service;

import com.circleup.call.client.FriendshipClient;
import com.circleup.call.client.FriendshipVerificationUnavailableException;
import com.circleup.call.client.GroupMembershipClient;
import com.circleup.call.client.NotificationEventPublisher;
import com.circleup.call.dto.CallHistoryPageResponse;
import com.circleup.call.dto.CallJoinResponse;
import com.circleup.call.dto.CallSessionResponse;
import com.circleup.call.dto.StartCallRequest;
import com.circleup.call.entity.CallParticipant;
import com.circleup.call.entity.CallSession;
import com.circleup.call.entity.CallStatus;
import com.circleup.call.entity.CallType;
import com.circleup.call.entity.ParticipantStatus;
import com.circleup.call.livekit.LiveKitClient;
import com.circleup.call.repository.CallParticipantRepository;
import com.circleup.call.repository.CallSessionRepository;
import com.circleup.call.signaling.CallSignalingService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DirectCallServiceTest {

	private CallSessionRepository callSessionRepository;
	private CallParticipantRepository callParticipantRepository;
	private GroupMembershipClient groupMembershipClient;
	private FriendshipClient friendshipClient;
	private LiveKitClient liveKitClient;
	private CallSignalingService signalingService;
	private NotificationEventPublisher notificationPublisher;
	private CallService callService;

	private final UUID aliceId = UUID.randomUUID();
	private final UUID bobId = UUID.randomUUID();
	private final UUID strangerId = UUID.randomUUID();
	private final UUID conversationId = UUID.randomUUID();

	@BeforeEach
	void setUp() {
		callSessionRepository = mock(CallSessionRepository.class);
		callParticipantRepository = mock(CallParticipantRepository.class);
		groupMembershipClient = mock(GroupMembershipClient.class);
		friendshipClient = mock(FriendshipClient.class);
		liveKitClient = mock(LiveKitClient.class);
		signalingService = mock(CallSignalingService.class);
		notificationPublisher = mock(NotificationEventPublisher.class);
		callService = new CallService(
				callSessionRepository,
				callParticipantRepository,
				groupMembershipClient,
				friendshipClient,
				liveKitClient,
				signalingService,
				notificationPublisher,
				Duration.ofSeconds(45)
		);
	}

	@Test
	void startDirectCallBetweenFriendsCreatesSessionAndSignalsRecipient() {
		when(friendshipClient.areFriends(aliceId, bobId)).thenReturn(true);
		when(callParticipantRepository.existsByUserIdAndStatus(bobId, ParticipantStatus.JOINED)).thenReturn(false);
		when(liveKitClient.generateParticipantToken(anyString(), eq(aliceId)))
				.thenReturn(new LiveKitClient.LiveKitAccessToken("lk-dm-token", "wss://lk.example", Instant.now().plusSeconds(900)));
		when(callSessionRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
		when(callParticipantRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

		CallJoinResponse resp = callService.startCall(aliceId,
				new StartCallRequest(null, CallType.VIDEO, null, bobId, conversationId));

		assertEquals(CallStatus.ACTIVE, resp.call().status());
		assertNull(resp.call().groupId());
		assertEquals(bobId, resp.call().recipientUserId());
		assertEquals(conversationId, resp.call().conversationId());
		assertEquals("lk-dm-token", resp.livekitToken());
		assertEquals(2, resp.call().participants().size());
		assertEquals(ParticipantStatus.JOINED, resp.call().participants().get(0).status());
		assertEquals(ParticipantStatus.RINGING, resp.call().participants().get(1).status());
		verify(liveKitClient).createRoom(resp.call().roomName());
		verify(signalingService).sendToUsers(eq(List.of(bobId)), eq("CALL_INCOMING"), any());
		verify(notificationPublisher).publish(any());
	}

	@Test
	void startDirectCallRejectsSelfCall() {
		assertThrows(IllegalArgumentException.class,
				() -> callService.startCall(aliceId, new StartCallRequest(null, CallType.AUDIO, null, aliceId, conversationId)));
		verify(liveKitClient, never()).createRoom(anyString());
	}

	@Test
	void startDirectCallRejectsNonFriends() {
		when(friendshipClient.areFriends(aliceId, strangerId)).thenReturn(false);
		assertThrows(GroupAccessDeniedException.class,
				() -> callService.startCall(aliceId, new StartCallRequest(null, CallType.AUDIO, null, strangerId, conversationId)));
		verify(liveKitClient, never()).createRoom(anyString());
		verify(callSessionRepository, never()).save(any());
	}

	@Test
	void startDirectCallFailsClosedWhenFriendshipServiceUnavailable() {
		when(friendshipClient.areFriends(aliceId, bobId))
				.thenThrow(new FriendshipVerificationUnavailableException("User service unreachable", null));
		assertThrows(FriendshipVerificationUnavailableException.class,
				() -> callService.startCall(aliceId, new StartCallRequest(null, CallType.AUDIO, null, bobId, conversationId)));
		verify(liveKitClient, never()).createRoom(anyString());
	}

	@Test
	void startDirectCallMarksRecipientBusyWhenAlreadyInAnotherCall() {
		when(friendshipClient.areFriends(aliceId, bobId)).thenReturn(true);
		when(callParticipantRepository.existsByUserIdAndStatus(bobId, ParticipantStatus.JOINED)).thenReturn(true);
		when(callSessionRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
		when(callParticipantRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

		CallJoinResponse resp = callService.startCall(aliceId,
				new StartCallRequest(null, CallType.VIDEO, null, bobId, conversationId));

		assertEquals(CallStatus.ENDED, resp.call().status());
		assertNull(resp.livekitToken());
		assertEquals(ParticipantStatus.BUSY, resp.call().participants().get(1).status());
		verify(liveKitClient, never()).createRoom(anyString());
		verify(signalingService, never()).sendToUsers(any(), eq("CALL_INCOMING"), any());
	}

	@Test
	void getCallRejectsThirdPartyAndUnfriendedDirectCallParticipant() {
		Instant now = Instant.now();
		UUID callId = UUID.randomUUID();
		CallSession direct = CallSession.createDirect(callId, aliceId, bobId, conversationId, "circleup-dm-" + callId, CallType.AUDIO, now);
		when(callSessionRepository.findById(callId)).thenReturn(Optional.of(direct));

		// Third party rejected
		assertThrows(GroupAccessDeniedException.class, () -> callService.getCall(strangerId, callId));

		// Unfriended participant rejected
		when(friendshipClient.areFriends(bobId, aliceId)).thenReturn(false);
		assertThrows(GroupAccessDeniedException.class, () -> callService.getCall(bobId, callId));

		// Accepted friend permitted
		when(friendshipClient.areFriends(bobId, aliceId)).thenReturn(true);
		when(callParticipantRepository.findByCallIdOrderByJoinedAtAsc(callId)).thenReturn(List.of());
		CallSessionResponse response = callService.getCall(bobId, callId);
		assertEquals(callId, response.id());
	}

	@Test
	void listConversationCallsAuthorizesParticipants() {
		Instant now = Instant.now();
		UUID callId = UUID.randomUUID();
		CallSession direct = CallSession.createDirect(callId, aliceId, bobId, conversationId, "circleup-dm-" + callId, CallType.VIDEO, now);
		when(callSessionRepository.findByConversationIdOrderByCreatedAtDesc(conversationId)).thenReturn(List.of(direct));
		when(callParticipantRepository.findByCallIdOrderByJoinedAtAsc(callId)).thenReturn(List.of(
				new CallParticipant(UUID.randomUUID(), callId, aliceId, now)
		));

		assertThrows(GroupAccessDeniedException.class, () -> callService.listConversationCalls(strangerId, conversationId));
		List<CallSessionResponse> list = callService.listConversationCalls(aliceId, conversationId);
		assertEquals(1, list.size());
		assertEquals(callId, list.get(0).id());
	}

	@Test
	void getCallHistoryReturnsPaginatedCallsWithCounterpartDetails() {
		Instant now = Instant.now();
		UUID outgoingId = UUID.randomUUID();
		UUID missedId = UUID.randomUUID();
		UUID groupCallId = UUID.randomUUID();
		UUID missingSessionId = UUID.randomUUID();

		CallSession outgoing = CallSession.createDirect(
				outgoingId, aliceId, bobId, conversationId, "direct-out", CallType.AUDIO, now.minusSeconds(90));
		outgoing.end(aliceId, now);
		CallSession missed = CallSession.createDirect(
				missedId, strangerId, aliceId, conversationId, "direct-in", CallType.VIDEO, now.minusSeconds(60));
		CallSession groupCall = new CallSession(
				groupCallId, UUID.randomUUID(), "Circle", strangerId, "group-call", CallType.VIDEO, now);
		CallParticipant missedParticipation = new CallParticipant(UUID.randomUUID(), missedId, aliceId, now);
		missedParticipation.markMissed(now);
		when(callParticipantRepository.findByUserIdOrderByCreatedAtDesc(aliceId)).thenReturn(List.of(
				new CallParticipant(UUID.randomUUID(), outgoingId, aliceId, now),
				missedParticipation,
				new CallParticipant(UUID.randomUUID(), groupCallId, aliceId, now),
				new CallParticipant(UUID.randomUUID(), missingSessionId, aliceId, now),
				new CallParticipant(UUID.randomUUID(), UUID.randomUUID(), aliceId, now)
		));
		when(callParticipantRepository.countByUserIdAndStatus(aliceId, ParticipantStatus.MISSED)).thenReturn(1L);
		when(callSessionRepository.findAllById(any())).thenReturn(List.of(outgoing, missed, groupCall));
		when(friendshipClient.findUserProfiles(any())).thenReturn(java.util.Map.of(
				bobId, new FriendshipClient.UserDisplayProfile(bobId, "Bob", "bob.png")
		));

		CallHistoryPageResponse history = callService.getCallHistory(aliceId, 0, 4);

		assertEquals(0, history.page());
		assertEquals(4, history.size());
		assertEquals(5, history.totalElements());
		assertEquals(1L, history.missedCount());
		assertTrue(history.hasNext());
		assertEquals(3, history.items().size());
		assertEquals("OUTGOING", history.items().get(0).direction());
		assertEquals(90L, history.items().get(0).durationSeconds());
		assertEquals("Bob", history.items().get(0).counterpartName());
		assertEquals("bob.png", history.items().get(0).counterpartAvatarUrl());
		assertEquals("MISSED", history.items().get(1).direction());
		assertEquals("CircleUp user", history.items().get(1).counterpartName());
		assertEquals("INCOMING", history.items().get(2).direction());
		assertEquals("Group call", history.items().get(2).counterpartName());
	}

	@Test
	void getCallHistoryClampsPaginationAndReturnsEmptyPage() {
		when(callParticipantRepository.findByUserIdOrderByCreatedAtDesc(aliceId)).thenReturn(List.of());
		when(callParticipantRepository.countByUserIdAndStatus(aliceId, ParticipantStatus.MISSED)).thenReturn(0L);

		CallHistoryPageResponse history = callService.getCallHistory(aliceId, -1, 100);

		assertEquals(0, history.page());
		assertEquals(50, history.size());
		assertEquals(0, history.totalElements());
		assertEquals(0, history.items().size());
		assertEquals(0L, history.missedCount());
		assertFalse(history.hasNext());
		verify(callSessionRepository, never()).findAllById(any());
		verify(friendshipClient, never()).findUserProfiles(any());
	}
}
