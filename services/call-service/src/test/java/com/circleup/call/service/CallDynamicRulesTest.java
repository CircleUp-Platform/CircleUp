package com.circleup.call.service;

import com.circleup.call.client.GroupMembershipClient;
import com.circleup.call.client.PlatformRuleClient;
import com.circleup.call.dto.StartCallRequest;
import com.circleup.call.entity.CallParticipant;
import com.circleup.call.entity.CallSession;
import com.circleup.call.entity.CallType;
import com.circleup.call.entity.ParticipantStatus;
import com.circleup.call.livekit.LiveKitClient;
import com.circleup.call.repository.CallParticipantRepository;
import com.circleup.call.repository.CallSessionRepository;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CallDynamicRulesTest {

	@Test
	void startCallBlockedWhenFeatureCallsDisabled() {
		CallSessionRepository sessionRepo = mock(CallSessionRepository.class);
		CallParticipantRepository partRepo = mock(CallParticipantRepository.class);
		GroupMembershipClient groupClient = mock(GroupMembershipClient.class);
		LiveKitClient liveKit = mock(LiveKitClient.class);
		PlatformRuleClient rules = mock(PlatformRuleClient.class);

		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		when(groupClient.isGroupMember(groupId, userId)).thenReturn(true);
		when(rules.isEnabled()).thenReturn(true);
		when(rules.getOptionalBooleanRule("feature.calls.enabled", null, null)).thenReturn(Optional.of(false));

		CallService service = new CallService(sessionRepo, partRepo, groupClient, liveKit, rules);

		assertThatThrownBy(() -> service.startCall(userId, new StartCallRequest(groupId, CallType.AUDIO)))
				.isInstanceOf(GroupAccessDeniedException.class)
				.hasMessageContaining("disabled by platform policy");

		verify(liveKit, never()).createRoom(any());
	}

	@Test
	void acceptCallBlockedWhenMaxParticipantsReached() {
		CallSessionRepository sessionRepo = mock(CallSessionRepository.class);
		CallParticipantRepository partRepo = mock(CallParticipantRepository.class);
		GroupMembershipClient groupClient = mock(GroupMembershipClient.class);
		LiveKitClient liveKit = mock(LiveKitClient.class);
		PlatformRuleClient rules = mock(PlatformRuleClient.class);

		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID creatorId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();

		CallSession session = new CallSession(callId, groupId, "Test Group", creatorId, "room-1", CallType.AUDIO, Instant.now());
		CallParticipant ringing = CallParticipant.ringing(UUID.randomUUID(), callId, userId, Instant.now(), Instant.now().plusSeconds(45));

		when(sessionRepo.findById(callId)).thenReturn(Optional.of(session));
		when(sessionRepo.findByIdForUpdate(callId)).thenReturn(Optional.of(session));
		when(groupClient.isGroupMember(groupId, userId)).thenReturn(true);
		when(partRepo.findByCallIdAndUserId(callId, userId)).thenReturn(Optional.of(ringing));
		when(rules.isEnabled()).thenReturn(true);
		when(rules.getOptionalLongRule("call.participants.max", null, null)).thenReturn(OptionalLong.of(2L));
		when(partRepo.countByCallIdAndStatus(callId, ParticipantStatus.JOINED)).thenReturn(2L);

		CallService service = new CallService(sessionRepo, partRepo, groupClient, liveKit, rules);

		assertThatThrownBy(() -> service.acceptCall(userId, callId))
				.isInstanceOf(ResourceConflictException.class)
				.hasMessageContaining("maximum allowed participants");

		verify(liveKit, never()).generateParticipantToken(any(), any());
	}

	@Test
	void enforceMaxCallDurationEndsOverdueActiveCalls() {
		CallSessionRepository sessionRepo = mock(CallSessionRepository.class);
		CallParticipantRepository partRepo = mock(CallParticipantRepository.class);
		GroupMembershipClient groupClient = mock(GroupMembershipClient.class);
		LiveKitClient liveKit = mock(LiveKitClient.class);
		PlatformRuleClient rules = mock(PlatformRuleClient.class);

		UUID callId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		UUID creatorId = UUID.randomUUID();
		CallSession oldSession = new CallSession(
				callId, groupId, "Test Group", creatorId, "room-old", CallType.VIDEO,
				Instant.now().minus(Duration.ofMinutes(90))
		);

		when(rules.isEnabled()).thenReturn(true);
		when(rules.getOptionalLongRule("call.duration.max_minutes", null, null)).thenReturn(OptionalLong.of(60L));
		when(sessionRepo.findAllByStatus(com.circleup.call.entity.CallStatus.ACTIVE)).thenReturn(List.of(oldSession));
		when(sessionRepo.endIfActive(any(), any(), any())).thenReturn(1);

		CallService service = new CallService(sessionRepo, partRepo, groupClient, liveKit, rules);
		int ended = service.enforceMaxCallDuration();

		assertThat(ended).isEqualTo(1);
		verify(partRepo).leaveAllJoinedForCall(any(), any());
		verify(partRepo).cancelAllRingingForCall(any(), any());
		verify(liveKit).deleteRoom("room-old");
	}
}
