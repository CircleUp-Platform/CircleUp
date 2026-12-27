package com.circleup.event.service;

import com.circleup.event.api.dto.CreateEventRequest;
import com.circleup.event.client.GroupMembershipClient;
import com.circleup.event.client.NotificationEventPublisher;
import com.circleup.event.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.event.domain.Event;
import com.circleup.event.repository.EventRepository;
import com.circleup.event.repository.EventRsvpRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class EventCreatedNotificationTest {

    @Mock private EventRepository eventRepository;
    @Mock private EventRsvpRepository eventRsvpRepository;
    @Mock private EventAccessPolicy accessPolicy;
    @Mock private NotificationEventPublisher notificationPublisher;
    @Mock private GroupMembershipClient groupMembershipClient;

    @Test
    void createEventNotifiesOtherGroupMembersWithEventCreatedAndExcludesCreator() {
        UUID creator = UUID.randomUUID();
        UUID memberA = UUID.randomUUID();
        UUID groupId = UUID.randomUUID();
        OffsetDateTime start = OffsetDateTime.now(ZoneOffset.UTC).plusDays(2);

        when(eventRepository.save(any(Event.class))).thenAnswer(inv -> inv.getArgument(0));
        when(groupMembershipClient.listGroupMemberIds(groupId, creator)).thenReturn(List.of(creator, memberA));

        EventService service = new EventService(
                eventRepository, eventRsvpRepository, accessPolicy, notificationPublisher, null, groupMembershipClient
        );
        var created = service.createEvent(creator, new CreateEventRequest(
                groupId, "Team Dinner", "Fun night", "Cafe", start, start.plusHours(2), start.minusHours(2), 10
        ));

        ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(notificationPublisher).publishAfterCommit(captor.capture());
        NotificationPayload p = captor.getValue();
        assertThat(p.type()).isEqualTo(NotificationType.EVENT_CREATED);
        assertThat(p.recipientUserId()).isEqualTo(memberA.toString());
        assertThat(p.actorUserId()).isEqualTo(creator.toString());
        assertThat(p.referenceType()).isEqualTo(NotificationReferenceType.EVENT);
        assertThat(p.referenceId()).isEqualTo(created.id().toString());
        assertThat(p.dedupKey()).isEqualTo("EVENT_CREATED:" + created.id() + ":" + memberA);
    }
}
