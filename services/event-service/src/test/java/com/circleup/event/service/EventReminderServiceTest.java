package com.circleup.event.service;

import com.circleup.event.client.NotificationEventPublisher;
import com.circleup.event.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.event.domain.Event;
import com.circleup.event.domain.EventReminder;
import com.circleup.event.domain.EventReminderStatus;
import com.circleup.event.domain.EventRsvp;
import com.circleup.event.domain.RsvpStatus;
import com.circleup.event.repository.EventReminderRepository;
import com.circleup.event.repository.EventRepository;
import com.circleup.event.repository.EventRsvpRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class EventReminderServiceTest {

    @Mock private EventReminderRepository reminderRepository;
    @Mock private EventRepository eventRepository;
    @Mock private EventRsvpRepository rsvpRepository;
    @Mock private EventAccessPolicy accessPolicy;
    @Mock private NotificationEventPublisher notificationPublisher;

    private EventReminderService service;

    @BeforeEach
    void setUp() {
        service = new EventReminderService(
                reminderRepository, eventRepository, rsvpRepository, accessPolicy, notificationPublisher, List.of(60)
        );
    }

    private Event sampleEvent(OffsetDateTime start) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        return new Event(
                UUID.randomUUID(), UUID.randomUUID(), "Dinner", "Desc", "Cafe",
                start, start.plusHours(2), start.minusHours(1), 10, UUID.randomUUID(), now, now
        );
    }

    @Test
    void schedulesReminderForFutureEventAndAvoidsDuplicate() {
        Event event = sampleEvent(OffsetDateTime.now(ZoneOffset.UTC).plusHours(3));
        when(reminderRepository.existsByEventIdAndOffsetMinutesAndEventStartSnapshot(event.getId(), 60, event.getStartTime()))
                .thenReturn(false)
                .thenReturn(true);

        service.scheduleDefaultReminders(event);
        service.scheduleDefaultReminders(event);

        verify(reminderRepository).save(any(EventReminder.class));
    }

    @Test
    void deliversReminderOnlyToGoingAndMaybeRsvpsWithDedupKey() {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        Event event = sampleEvent(now.plusMinutes(59));
        UUID goingUser = UUID.randomUUID();
        UUID notGoingUser = UUID.randomUUID();

        EventReminder reminder = new EventReminder(
                UUID.randomUUID(), event.getId(), event.getGroupId(), 60,
                now.minusMinutes(1), event.getStartTime(), 3, now.minusHours(1)
        );

        when(reminderRepository.findDueReminders(EventReminderStatus.PENDING, now)).thenReturn(List.of(reminder));
        when(eventRepository.findById(event.getId())).thenReturn(Optional.of(event));
        when(rsvpRepository.findAllByEventId(event.getId())).thenReturn(List.of(
                new EventRsvp(UUID.randomUUID(), event.getId(), goingUser, RsvpStatus.GOING, now, now),
                new EventRsvp(UUID.randomUUID(), event.getId(), notGoingUser, RsvpStatus.NOT_GOING, now, now)
        ));

        int count = service.processDueReminders(now);
        assertThat(count).isEqualTo(1);
        assertThat(reminder.getStatus()).isEqualTo(EventReminderStatus.SENT);

        ArgumentCaptor<NotificationPayload> payload = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(notificationPublisher).publishAfterCommit(payload.capture());
        assertThat(payload.getValue().recipientUserId()).isEqualTo(goingUser.toString());
        assertThat(payload.getValue().dedupKey()).startsWith("EVENT_REMINDER:" + event.getId() + ":60:");
    }

    @Test
    void cancelsReminderForCancelledEventWithoutNotifying() {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        Event event = sampleEvent(now.plusMinutes(30));
        event.cancel();
        EventReminder reminder = new EventReminder(
                UUID.randomUUID(), event.getId(), event.getGroupId(), 60,
                now.minusMinutes(1), event.getStartTime(), 3, now.minusHours(1)
        );

        when(reminderRepository.findDueReminders(EventReminderStatus.PENDING, now)).thenReturn(List.of(reminder));
        when(eventRepository.findById(event.getId())).thenReturn(Optional.of(event));

        service.processDueReminders(now);
        assertThat(reminder.getStatus()).isEqualTo(EventReminderStatus.CANCELLED);
        verify(notificationPublisher, never()).publishAfterCommit(any());
    }

    @Test
    void retriesOnTransientDeliveryFailureAndReschedulesOnTimeChange() {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        Event event = sampleEvent(now.plusMinutes(50));
        UUID goingUser = UUID.randomUUID();
        EventReminder reminder = new EventReminder(
                UUID.randomUUID(), event.getId(), event.getGroupId(), 60,
                now.minusMinutes(1), event.getStartTime(), 3, now.minusHours(1)
        );

        when(reminderRepository.findDueReminders(EventReminderStatus.PENDING, now)).thenReturn(List.of(reminder));
        when(eventRepository.findById(event.getId())).thenReturn(Optional.of(event));
        when(rsvpRepository.findAllByEventId(event.getId())).thenReturn(List.of(
                new EventRsvp(UUID.randomUUID(), event.getId(), goingUser, RsvpStatus.GOING, now, now)
        ));
        doThrow(new RuntimeException("transient gRPC error"))
                .when(notificationPublisher).publishAfterCommit(any());

        service.processDueReminders(now);
        assertThat(reminder.getStatus()).isEqualTo(EventReminderStatus.PENDING);
        assertThat(reminder.getAttemptCount()).isEqualTo(1);
        assertThat(reminder.getNextAttemptAt()).isAfter(now);

        service.rescheduleReminders(event);
        verify(reminderRepository).cancelPendingByEventId(eqOrAny(event.getId()), any());
    }

    private static UUID eqOrAny(UUID id) {
        return org.mockito.ArgumentMatchers.eq(id);
    }
}
