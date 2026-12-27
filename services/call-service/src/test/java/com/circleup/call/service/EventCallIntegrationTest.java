package com.circleup.call.service;

import com.circleup.call.client.GroupMembershipClient;
import com.circleup.call.dto.StartCallRequest;
import com.circleup.call.entity.CallSession;
import com.circleup.call.entity.CallStatus;
import com.circleup.call.entity.CallType;
import com.circleup.call.livekit.LiveKitClient;
import com.circleup.call.repository.CallParticipantRepository;
import com.circleup.call.repository.CallSessionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class EventCallIntegrationTest {

    @Mock private CallSessionRepository callSessionRepository;
    @Mock private CallParticipantRepository callParticipantRepository;
    @Mock private GroupMembershipClient groupMembershipClient;
    @Mock private LiveKitClient liveKitClient;

    private CallService callService;

    @BeforeEach
    void setUp() {
        callService = new CallService(callSessionRepository, callParticipantRepository, groupMembershipClient, liveKitClient);
    }

    @Test
    void rejectsDuplicateActiveCallForSameEvent() {
        UUID actor = UUID.randomUUID();
        UUID groupId = UUID.randomUUID();
        UUID eventId = UUID.randomUUID();
        CallSession active = new CallSession(UUID.randomUUID(), groupId, "G", actor, "room-1", CallType.VIDEO, Instant.now());
        active.setEventId(eventId);

        when(groupMembershipClient.isGroupMember(groupId, actor)).thenReturn(true);
        when(callSessionRepository.findFirstByGroupIdAndEventIdAndStatus(groupId, eventId, CallStatus.ACTIVE))
                .thenReturn(Optional.of(active));

        assertThatThrownBy(() -> callService.startCall(actor, new StartCallRequest(groupId, CallType.VIDEO, eventId)))
                .isInstanceOf(ResourceConflictException.class)
                .hasMessageContaining("active call already exists for this event");
    }

    @Test
    void getEventCallReturnsSessionForGroupMemberAndDeniesNonMember() {
        UUID member = UUID.randomUUID();
        UUID outsider = UUID.randomUUID();
        UUID groupId = UUID.randomUUID();
        UUID eventId = UUID.randomUUID();
        CallSession session = new CallSession(UUID.randomUUID(), groupId, "G", member, "room-2", CallType.AUDIO, Instant.now());
        session.setEventId(eventId);

        when(groupMembershipClient.isGroupMember(groupId, member)).thenReturn(true);
        when(callSessionRepository.findFirstByGroupIdAndEventIdOrderByStartedAtDesc(groupId, eventId))
                .thenReturn(Optional.of(session));
        when(callParticipantRepository.findByCallIdOrderByJoinedAtAsc(session.getId())).thenReturn(List.of());

        var result = callService.getEventCall(member, groupId, eventId);
        assertThat(result).isNotNull();
        assertThat(result.eventId()).isEqualTo(eventId);

        when(groupMembershipClient.isGroupMember(groupId, outsider)).thenReturn(false);
        assertThatThrownBy(() -> callService.getEventCall(outsider, groupId, eventId))
                .isInstanceOf(GroupAccessDeniedException.class);
    }
}
