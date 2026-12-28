package com.circleup.call.service;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.circleup.call.client.GroupMembershipClient;
import com.circleup.call.client.NotificationEventPublisher;
import com.circleup.call.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.call.dto.IncomingCallResponse;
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
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class GroupWideCallLifecycleTest {

	private CallSessionRepository sessionRepo;
	private CallParticipantRepository participantRepo;
	private GroupMembershipClient groupClient;
	private LiveKitClient liveKitClient;
	private CallSignalingService signaling;
	private NotificationEventPublisher notificationPublisher;
	private CallService callService;

	@BeforeEach
	void setUp() {
		sessionRepo = mock(CallSessionRepository.class);
		participantRepo = mock(CallParticipantRepository.class);
		groupClient = mock(GroupMembershipClient.class);
		liveKitClient = mock(LiveKitClient.class);
		signaling = mock(CallSignalingService.class);
		notificationPublisher = mock(NotificationEventPublisher.class);
		callService = new CallService(
				sessionRepo, participantRepo, groupClient, liveKitClient,
				signaling, notificationPublisher, Duration.ofSeconds(45)
		);
	}

	@Test
	void startCallRingsAndNotifiesEveryOtherActiveMemberExcludingCaller() {
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID memberB = UUID.randomUUID();
		UUID memberC = UUID.randomUUID();

		when(groupClient.isGroupMember(groupId, caller)).thenReturn(true);
		when(sessionRepo.findFirstByGroupIdAndStatus(groupId, CallStatus.ACTIVE)).thenReturn(Optional.empty());
		when(groupClient.listGroupMembers(groupId)).thenReturn(
				new GroupMembershipClient.GroupMembers(List.of(caller, memberB, memberC), "Weekend Group")
		);
		when(liveKitClient.generateParticipantToken(any(), eq(caller)))
				.thenReturn(new LiveKitClient.LiveKitAccessToken("secret-lk-token", "ws://livekit", Instant.now().plusSeconds(60)));
		when(sessionRepo.save(any(CallSession.class))).thenAnswer(inv -> inv.getArgument(0));
		when(participantRepo.save(any(CallParticipant.class))).thenAnswer(inv -> inv.getArgument(0));

		var resp = callService.startCall(caller, new StartCallRequest(groupId, CallType.VIDEO));
		UUID callId = resp.call().id();

		// 1 JOINED (caller) + 2 RINGING (memberB, memberC)
		assertThat(resp.call().participants()).hasSize(3);
		assertThat(resp.call().participants())
				.filteredOn(p -> p.userId().equals(caller))
				.allMatch(p -> p.status() == ParticipantStatus.JOINED);
		assertThat(resp.call().participants())
				.filteredOn(p -> !p.userId().equals(caller))
				.allMatch(p -> p.status() == ParticipantStatus.RINGING);

		// SSE CALL_INCOMING excludes caller and omits LiveKit token/roomName
		ArgumentCaptor<IncomingCallResponse> incomingCaptor = ArgumentCaptor.forClass(IncomingCallResponse.class);
		verify(signaling).sendToUsers(eq(List.of(memberB, memberC)), eq("CALL_INCOMING"), incomingCaptor.capture());
		assertThat(incomingCaptor.getValue().groupName()).isEqualTo("Weekend Group");
		assertThat(incomingCaptor.getValue().callId()).isEqualTo(callId);

		// CALL_STARTED notification sent to memberB and memberC only, safe body
		ArgumentCaptor<NotificationPayload> notifCaptor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(notificationPublisher, times(2)).publish(notifCaptor.capture());
		assertThat(notifCaptor.getAllValues()).extracting(NotificationPayload::recipientUserId)
				.containsExactlyInAnyOrder(memberB.toString(), memberC.toString());
		assertThat(notifCaptor.getAllValues()).allSatisfy(n -> {
			assertThat(n.type()).isEqualTo(NotificationType.CALL_STARTED);
			assertThat(n.referenceType()).isEqualTo(NotificationReferenceType.CALL);
			assertThat(n.referenceId()).isEqualTo(callId.toString());
			assertThat(n.groupId()).isEqualTo(groupId.toString());
			assertThat(n.body()).isEqualTo("A group call has started. Join your group.");
			assertThat(n.body()).doesNotContain("secret-lk-token").doesNotContain("circleup-");
			assertThat(n.dedupKey()).isEqualTo("CALL_STARTED:" + callId + ":" + n.recipientUserId());
		});
	}

	@Test
	void acceptCallValidatesInvitationBeforeIssuingLiveKitToken() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID uninvited = UUID.randomUUID();
		CallSession session = new CallSession(callId, groupId, caller, "room-1", CallType.AUDIO, Instant.now());

		when(sessionRepo.findById(callId)).thenReturn(Optional.of(session));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(session));
		when(groupClient.isGroupMember(groupId, uninvited)).thenReturn(true);
		when(participantRepo.findByCallIdAndUserId(callId, uninvited)).thenReturn(Optional.empty());

		assertThatThrownBy(() -> callService.acceptCall(uninvited, callId))
				.isInstanceOf(GroupAccessDeniedException.class);
		verify(liveKitClient, never()).generateParticipantToken(any(), any());
	}

	@Test
	void earlyCallerEndCancelsRingingWithoutSendingCallMissed() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID invitee = UUID.randomUUID();
		CallSession session = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.AUDIO, Instant.now());
		CallSession endedSession = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.AUDIO, Instant.now());
		endedSession.end(caller, Instant.now());
		CallParticipant joinedCaller = new CallParticipant(UUID.randomUUID(), callId, caller, Instant.now());
		CallParticipant ringingInvitee = CallParticipant.ringing(UUID.randomUUID(), callId, invitee, Instant.now(), Instant.now().plusSeconds(45));

		when(sessionRepo.findById(callId)).thenReturn(Optional.of(session), Optional.of(endedSession));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(session));
		when(sessionRepo.endIfActive(eq(callId), eq(caller), any())).thenReturn(1);
		when(groupClient.isGroupMember(groupId, caller)).thenReturn(true);
		when(participantRepo.findByCallIdAndStatus(callId, ParticipantStatus.JOINED)).thenReturn(List.of(joinedCaller));
		when(participantRepo.findByCallIdAndStatus(callId, ParticipantStatus.RINGING)).thenReturn(List.of(ringingInvitee));
		when(participantRepo.leaveAllJoinedForCall(eq(callId), any())).thenReturn(1);
		when(participantRepo.cancelAllRingingForCall(eq(callId), any())).thenReturn(1);
		when(participantRepo.findByCallIdOrderByJoinedAtAsc(callId)).thenReturn(List.of(joinedCaller, ringingInvitee));

		callService.endCall(caller, callId);

		verify(participantRepo).cancelAllRingingForCall(eq(callId), any());
		verify(signaling).sendToUsers(anyCollection(), eq("CALL_ENDED"), any());
		// Safeguard: NEVER emit CALL_MISSED on early caller end/cancel!
		verifyNoInteractions(notificationPublisher);
	}

	@Test
	void expireTimedOutInvitationsMarksMissedAndPublishesCallMissedOnce() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID invitee = UUID.randomUUID();
		Instant past = Instant.now().minusSeconds(60);
		CallSession session = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.AUDIO, past);
		CallParticipant expired = CallParticipant.ringing(UUID.randomUUID(), callId, invitee, past, past.plusSeconds(45));

		when(participantRepo.findByStatusAndRingExpiresAtLessThanEqual(eq(ParticipantStatus.RINGING), any()))
				.thenReturn(List.of(expired));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(session));
		// First sweep wins conditional update (1 row), second sweep loses (0 rows) — e.g. accept won race or concurrent sweep!
		when(participantRepo.markMissedIfExpiredRinging(eq(callId), eq(invitee), any()))
				.thenReturn(1, 0);

		int firstCount = callService.expireTimedOutInvitations();
		int secondCount = callService.expireTimedOutInvitations();

		assertThat(firstCount).isEqualTo(1);
		assertThat(secondCount).isZero();
		verify(signaling, times(1)).sendToUser(eq(invitee), eq("CALL_EXPIRED"), any());

		ArgumentCaptor<NotificationPayload> notifCaptor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(notificationPublisher, times(1)).publish(notifCaptor.capture());
		NotificationPayload missed = notifCaptor.getValue();
		assertThat(missed.type()).isEqualTo(NotificationType.CALL_MISSED);
		assertThat(missed.recipientUserId()).isEqualTo(invitee.toString());
		assertThat(missed.dedupKey()).isEqualTo("CALL_MISSED:" + callId + ":" + invitee);
	}

	@Test
	void declineCallTransitionsRingingToDeclinedIdempotentlyAndRestrictsFanOut() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID invitee = UUID.randomUUID();
		CallSession session = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.VIDEO, Instant.now());
		CallParticipant ringing = CallParticipant.ringing(UUID.randomUUID(), callId, invitee, Instant.now(), Instant.now().plusSeconds(45));
		CallParticipant declined = CallParticipant.ringing(ringing.getId(), callId, invitee, Instant.now(), Instant.now().plusSeconds(45));
		declined.decline(Instant.now());
		CallParticipant joinedCaller = new CallParticipant(UUID.randomUUID(), callId, caller, Instant.now());

		when(sessionRepo.findById(callId)).thenReturn(Optional.of(session));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(session));
		when(groupClient.isGroupMember(groupId, invitee)).thenReturn(true);
		when(participantRepo.findByCallIdAndUserId(callId, invitee))
				.thenReturn(Optional.of(ringing), Optional.of(declined), Optional.of(declined));
		when(participantRepo.declineIfRinging(eq(callId), eq(invitee), any())).thenReturn(1);
		when(participantRepo.findByCallIdAndStatusIn(eq(callId), anyCollection()))
				.thenReturn(List.of(joinedCaller));

		var r1 = callService.declineCall(invitee, callId);
		var r2 = callService.declineCall(invitee, callId);

		assertThat(r1.status()).isEqualTo(ParticipantStatus.DECLINED);
		assertThat(r2.status()).isEqualTo(ParticipantStatus.DECLINED);
		// Only eligible JOINED/RINGING participants receive the status update
		verify(signaling, times(1)).sendToUsers(eq(List.of(caller)), eq("CALL_PARTICIPANT_UPDATED"), any());
	}

	@Test
	void acceptVsDeclineAndEndRacesPreventConflictingStateOrTokenIssuance() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID invitee = UUID.randomUUID();
		CallSession active = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.VIDEO, Instant.now());
		CallParticipant ringing = CallParticipant.ringing(UUID.randomUUID(), callId, invitee, Instant.now(), Instant.now().plusSeconds(45));
		CallParticipant declined = CallParticipant.ringing(ringing.getId(), callId, invitee, Instant.now(), Instant.now().plusSeconds(45));
		declined.decline(Instant.now());

		// Accept loses race to concurrent decline (conditional update returns 0 rows)
		when(sessionRepo.findById(callId)).thenReturn(Optional.of(active));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(active));
		when(groupClient.isGroupMember(groupId, invitee)).thenReturn(true);
		when(participantRepo.findByCallIdAndUserId(callId, invitee))
				.thenReturn(Optional.of(ringing), Optional.of(declined));
		when(participantRepo.acceptIfRinging(eq(callId), eq(invitee), any())).thenReturn(0);

		assertThatThrownBy(() -> callService.acceptCall(invitee, callId))
				.isInstanceOf(ResourceConflictException.class);
		verify(liveKitClient, never()).generateParticipantToken(any(), any());

		// Accept/Decline rejected after call ENDED (fresh RINGING row ensures ENDED session guard is exercised)
		CallSession ended = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.VIDEO, Instant.now());
		ended.end(caller, Instant.now());
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(ended));
		when(participantRepo.findByCallIdAndUserId(callId, invitee)).thenReturn(Optional.of(ringing));

		assertThatThrownBy(() -> callService.acceptCall(invitee, callId))
				.isInstanceOf(ResourceConflictException.class);
		assertThatThrownBy(() -> callService.declineCall(invitee, callId))
				.isInstanceOf(ResourceConflictException.class);
		verify(liveKitClient, never()).generateParticipantToken(any(), any());
	}

	@Test
	void joinCallRejectsDeclinedCancelledMissedAndExpiredWithoutLiveKitToken() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID invitee = UUID.randomUUID();
		CallSession active = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.AUDIO, Instant.now());

		when(sessionRepo.findById(callId)).thenReturn(Optional.of(active));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(active));
		when(groupClient.isGroupMember(groupId, invitee)).thenReturn(true);

		for (ParticipantStatus disallowed : List.of(
				ParticipantStatus.DECLINED, ParticipantStatus.CANCELLED, ParticipantStatus.MISSED)) {
			CallParticipant p = CallParticipant.ringing(UUID.randomUUID(), callId, invitee, Instant.now(), Instant.now().plusSeconds(45));
			if (disallowed == ParticipantStatus.DECLINED) p.decline(Instant.now());
			if (disallowed == ParticipantStatus.CANCELLED) p.cancelInvitation(Instant.now());
			if (disallowed == ParticipantStatus.MISSED) p.markMissed(Instant.now());
			when(participantRepo.findByCallIdAndUserId(callId, invitee)).thenReturn(Optional.of(p));

			assertThatThrownBy(() -> callService.joinCall(invitee, callId))
					.isInstanceOf(ResourceConflictException.class);
		}
		verify(liveKitClient, never()).generateParticipantToken(any(), any());
	}

	@Test
	void leftParticipantCanRejoinActiveCallButNotEndedCall() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID invitee = UUID.randomUUID();
		CallSession active = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.VIDEO, Instant.now());
		CallParticipant leftParticipant = new CallParticipant(UUID.randomUUID(), callId, invitee, Instant.now());
		leftParticipant.leave(Instant.now());
		CallParticipant joinedCaller = new CallParticipant(UUID.randomUUID(), callId, caller, Instant.now());

		when(sessionRepo.findById(callId)).thenReturn(Optional.of(active));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(active));
		when(groupClient.isGroupMember(groupId, invitee)).thenReturn(true);
		when(participantRepo.findByCallIdAndUserId(callId, invitee)).thenReturn(Optional.of(leftParticipant));
		when(participantRepo.rejoinIfLeft(eq(callId), eq(invitee), any())).thenReturn(1);
		when(participantRepo.findByCallIdOrderByJoinedAtAsc(callId)).thenReturn(List.of(joinedCaller, leftParticipant));
		when(participantRepo.findByCallIdAndStatusIn(eq(callId), anyCollection())).thenReturn(List.of(joinedCaller));
		when(liveKitClient.generateParticipantToken("room-1", invitee))
				.thenReturn(new LiveKitClient.LiveKitAccessToken("lk-rejoin", "ws://livekit", Instant.now().plusSeconds(60)));

		var rejoined = callService.joinCall(invitee, callId);
		assertThat(rejoined.livekitToken()).isEqualTo("lk-rejoin");
		verify(participantRepo).rejoinIfLeft(eq(callId), eq(invitee), any());
		verify(signaling).sendToUsers(eq(List.of(caller)), eq("CALL_PARTICIPANT_UPDATED"), any());

		// LEFT participant cannot rejoin once call is ENDED (no token issued)
		CallSession ended = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.VIDEO, Instant.now());
		ended.end(caller, Instant.now());
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(ended));

		assertThatThrownBy(() -> callService.joinCall(invitee, callId))
				.isInstanceOf(ResourceConflictException.class);
		verify(liveKitClient, times(1)).generateParticipantToken("room-1", invitee);
	}

	@Test
	void getIncomingCallsReturnsPersistedGroupNameSnapshot() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID invitee = UUID.randomUUID();
		Instant now = Instant.now();
		CallSession session = new CallSession(callId, groupId, "Weekend Group", caller, "room-1", CallType.VIDEO, now);
		CallParticipant ringing = CallParticipant.ringing(UUID.randomUUID(), callId, invitee, now, now.plusSeconds(45));

		when(participantRepo.findByUserIdAndStatus(invitee, ParticipantStatus.RINGING)).thenReturn(List.of(ringing));
		when(sessionRepo.findById(callId)).thenReturn(Optional.of(session));

		List<IncomingCallResponse> recovered = callService.getIncomingCalls(invitee);
		assertThat(recovered).hasSize(1);
		assertThat(recovered.get(0).groupName()).isEqualTo("Weekend Group");
		assertThat(recovered.get(0).callId()).isEqualTo(callId);
	}

	@Test
	void singleInviteeDeclineAutoEndsCallerOnlySession() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID invitee = UUID.randomUUID();
		CallSession session = new CallSession(callId, groupId, "Weekend Group", caller, "room-auto-decline", CallType.VIDEO, Instant.now());
		CallParticipant ringing = CallParticipant.ringing(UUID.randomUUID(), callId, invitee, Instant.now(), Instant.now().plusSeconds(45));
		CallParticipant declined = CallParticipant.ringing(ringing.getId(), callId, invitee, Instant.now(), Instant.now().plusSeconds(45));
		declined.decline(Instant.now());
		CallParticipant joinedCaller = new CallParticipant(UUID.randomUUID(), callId, caller, Instant.now());

		when(sessionRepo.findById(callId)).thenReturn(Optional.of(session));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(session));
		when(groupClient.isGroupMember(groupId, invitee)).thenReturn(true);
		when(participantRepo.findByCallIdAndUserId(callId, invitee)).thenReturn(Optional.of(ringing), Optional.of(declined));
		when(participantRepo.declineIfRinging(eq(callId), eq(invitee), any())).thenReturn(1);
		when(participantRepo.findByCallIdOrderByJoinedAtAsc(callId)).thenReturn(List.of(joinedCaller, declined));
		when(sessionRepo.endIfActive(eq(callId), eq(caller), any())).thenReturn(1);
		when(participantRepo.findByCallIdAndStatusIn(eq(callId), anyCollection())).thenReturn(List.of());

		callService.declineCall(invitee, callId);

		verify(sessionRepo).endIfActive(eq(callId), eq(caller), any());
		verify(participantRepo).leaveAllJoinedForCall(eq(callId), any());
		verify(signaling).sendToUsers(eq(List.of(caller, invitee)), eq("CALL_ENDED"), any());
		verify(liveKitClient).deleteRoom("room-auto-decline");
		verifyNoInteractions(notificationPublisher); // Never emit CALL_MISSED on decline!
	}

	@Test
	void declineDoesNotAutoEndWhenAnotherInviteeIsStillRingingOrJoined() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID inviteeA = UUID.randomUUID();
		UUID inviteeB = UUID.randomUUID();
		CallSession session = new CallSession(callId, groupId, "Weekend Group", caller, "room-stay-active", CallType.AUDIO, Instant.now());
		CallParticipant ringingA = CallParticipant.ringing(UUID.randomUUID(), callId, inviteeA, Instant.now(), Instant.now().plusSeconds(45));
		CallParticipant declinedA = CallParticipant.ringing(ringingA.getId(), callId, inviteeA, Instant.now(), Instant.now().plusSeconds(45));
		declinedA.decline(Instant.now());
		CallParticipant ringingB = CallParticipant.ringing(UUID.randomUUID(), callId, inviteeB, Instant.now(), Instant.now().plusSeconds(45));
		CallParticipant joinedCaller = new CallParticipant(UUID.randomUUID(), callId, caller, Instant.now());

		when(sessionRepo.findById(callId)).thenReturn(Optional.of(session));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(session));
		when(groupClient.isGroupMember(groupId, inviteeA)).thenReturn(true);
		when(participantRepo.findByCallIdAndUserId(callId, inviteeA)).thenReturn(Optional.of(ringingA), Optional.of(declinedA));
		when(participantRepo.declineIfRinging(eq(callId), eq(inviteeA), any())).thenReturn(1);
		when(participantRepo.findByCallIdOrderByJoinedAtAsc(callId)).thenReturn(List.of(joinedCaller, declinedA, ringingB));
		when(participantRepo.findByCallIdAndStatusIn(eq(callId), anyCollection())).thenReturn(List.of(joinedCaller, ringingB));

		callService.declineCall(inviteeA, callId);
		verify(sessionRepo, never()).endIfActive(any(), any(), any());
		verify(signaling, never()).sendToUsers(anyCollection(), eq("CALL_ENDED"), any());

		// Also stays active when inviteeB is already JOINED
		CallParticipant joinedB = new CallParticipant(UUID.randomUUID(), callId, inviteeB, Instant.now());
		when(participantRepo.findByCallIdAndUserId(callId, inviteeA)).thenReturn(Optional.of(ringingA), Optional.of(declinedA));
		when(participantRepo.findByCallIdOrderByJoinedAtAsc(callId)).thenReturn(List.of(joinedCaller, declinedA, joinedB));

		callService.declineCall(inviteeA, callId);
		verify(sessionRepo, never()).endIfActive(any(), any(), any());
		verify(liveKitClient, never()).deleteRoom(any());
	}

	@Test
	void timeoutAutoEndsCallerOnlySessionAndEmitsSingleCallMissed() {
		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID caller = UUID.randomUUID();
		UUID invitee = UUID.randomUUID();
		Instant past = Instant.now().minusSeconds(60);
		CallSession session = new CallSession(callId, groupId, "Weekend Group", caller, "room-auto-miss", CallType.VIDEO, past);
		CallParticipant expired = CallParticipant.ringing(UUID.randomUUID(), callId, invitee, past, past.plusSeconds(45));
		CallParticipant missed = CallParticipant.ringing(expired.getId(), callId, invitee, past, past.plusSeconds(45));
		missed.markMissed(Instant.now());
		CallParticipant joinedCaller = new CallParticipant(UUID.randomUUID(), callId, caller, past);

		when(participantRepo.findByStatusAndRingExpiresAtLessThanEqual(eq(ParticipantStatus.RINGING), any()))
				.thenReturn(List.of(expired));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(session));
		when(participantRepo.markMissedIfExpiredRinging(eq(callId), eq(invitee), any())).thenReturn(1, 0);
		when(participantRepo.findByCallIdOrderByJoinedAtAsc(callId)).thenReturn(List.of(joinedCaller, missed));
		when(sessionRepo.endIfActive(eq(callId), eq(caller), any())).thenReturn(1);

		assertThat(callService.expireTimedOutInvitations()).isEqualTo(1);
		assertThat(callService.expireTimedOutInvitations()).isZero();

		verify(sessionRepo, times(1)).endIfActive(eq(callId), eq(caller), any());
		verify(signaling, times(1)).sendToUser(eq(caller), eq("CALL_ENDED"), any());
		verify(notificationPublisher, times(1)).publish(any(NotificationPayload.class));
		verify(liveKitClient, times(1)).deleteRoom("room-auto-miss");
	}
}
