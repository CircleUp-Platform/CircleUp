package com.circleup.event.service;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.circleup.event.api.dto.UpdateEventRequest;
import com.circleup.event.client.NotificationEventPublisher;
import com.circleup.event.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.event.domain.Event;
import com.circleup.event.domain.EventRsvp;
import com.circleup.event.domain.RsvpStatus;
import com.circleup.event.repository.EventRepository;
import com.circleup.event.repository.EventRsvpRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class EventNotificationEventsTest {

    private EventRepository eventRepository;
    private EventRsvpRepository rsvpRepository;
    private EventAccessPolicy accessPolicy;
    private NotificationEventPublisher publisher;
    private EventService eventService;

    @BeforeEach
    void setUp() {
        eventRepository = mock(EventRepository.class);
        rsvpRepository = mock(EventRsvpRepository.class);
        accessPolicy = mock(EventAccessPolicy.class);
        publisher = mock(NotificationEventPublisher.class);
        eventService = new EventService(eventRepository, rsvpRepository, accessPolicy, publisher);
    }

    @Test
    void updateEventSuppressesNoOpAndNotifiesRsvpParticipantsExcludingActor() {
        UUID eventId = UUID.randomUUID();
        UUID groupId = UUID.randomUUID();
        UUID creator = UUID.randomUUID();
        UUID participant = UUID.randomUUID();
        OffsetDateTime start = OffsetDateTime.now().plusDays(2);
        OffsetDateTime end = start.plusHours(2);
        Event event = new Event(eventId, groupId, "Trip", "desc", "Ooty", start, end, null, 10, creator, OffsetDateTime.now(), OffsetDateTime.now());

        when(eventRepository.findByIdForUpdate(eventId)).thenReturn(Optional.of(event));
        when(eventRepository.save(any(Event.class))).thenAnswer(inv -> inv.getArgument(0));
        when(rsvpRepository.findAllByEventId(eventId)).thenReturn(List.of(
                new EventRsvp(UUID.randomUUID(), eventId, creator, RsvpStatus.GOING, OffsetDateTime.now(), OffsetDateTime.now()),
                new EventRsvp(UUID.randomUUID(), eventId, participant, RsvpStatus.GOING, OffsetDateTime.now(), OffsetDateTime.now())
        ));

        // No-op update -> zero notifications
        eventService.updateEvent(creator, eventId, new UpdateEventRequest("Trip", "desc", "Ooty", start, end, null, 10));
        verify(publisher, never()).publishAfterCommit(any());

        // Real update -> notifies participant only (excludes creator)
        eventService.updateEvent(creator, eventId, new UpdateEventRequest("Trip Updated", "desc", "Ooty", start, end, null, 10));
        ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(publisher).publishAfterCommit(captor.capture());
        NotificationPayload p = captor.getValue();
        assertThat(p.type()).isEqualTo(NotificationType.EVENT_UPDATED);
        assertThat(p.referenceType()).isEqualTo(NotificationReferenceType.EVENT);
        assertThat(p.recipientUserId()).isEqualTo(participant.toString());
        assertThat(p.actorUserId()).isEqualTo(creator.toString());
        assertThat(p.dedupKey()).startsWith("EVENT_UPDATED:" + eventId + ":" + participant + ":");
    }

    @Test
    void cancelEventNotifiesOnlyGoingAndMaybeExcludingCanceller() {
        UUID eventId = UUID.randomUUID();
        UUID groupId = UUID.randomUUID();
        UUID creator = UUID.randomUUID();
        UUID goingUser = UUID.randomUUID();
        UUID maybeUser = UUID.randomUUID();
        UUID declinedUser = UUID.randomUUID();
        OffsetDateTime start = OffsetDateTime.now().plusDays(2);
        Event event = new Event(eventId, groupId, "Meetup", "desc", "Park", start, start.plusHours(1), null, 10, creator, OffsetDateTime.now(), OffsetDateTime.now());

        when(eventRepository.findById(eventId)).thenReturn(Optional.of(event));
        when(eventRepository.save(any(Event.class))).thenAnswer(inv -> inv.getArgument(0));
        when(rsvpRepository.findAllByEventId(eventId)).thenReturn(List.of(
                new EventRsvp(UUID.randomUUID(), eventId, creator, RsvpStatus.GOING, OffsetDateTime.now(), OffsetDateTime.now()),
                new EventRsvp(UUID.randomUUID(), eventId, goingUser, RsvpStatus.GOING, OffsetDateTime.now(), OffsetDateTime.now()),
                new EventRsvp(UUID.randomUUID(), eventId, maybeUser, RsvpStatus.MAYBE, OffsetDateTime.now(), OffsetDateTime.now()),
                new EventRsvp(UUID.randomUUID(), eventId, declinedUser, RsvpStatus.NOT_GOING, OffsetDateTime.now(), OffsetDateTime.now())
        ));

        eventService.cancelEvent(creator, eventId);

        ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(publisher, org.mockito.Mockito.times(2)).publishAfterCommit(captor.capture());
        assertThat(captor.getAllValues()).extracting(NotificationPayload::recipientUserId)
                .containsExactlyInAnyOrder(goingUser.toString(), maybeUser.toString());
        assertThat(captor.getAllValues()).allSatisfy(n -> {
            assertThat(n.type()).isEqualTo(NotificationType.EVENT_CANCELLED);
            assertThat(n.dedupKey()).isEqualTo("EVENT_CANCELLED:" + eventId + ":" + n.recipientUserId());
        });
    }
}
