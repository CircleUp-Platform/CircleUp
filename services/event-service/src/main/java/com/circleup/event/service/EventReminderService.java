package com.circleup.event.service;

import com.circleup.event.api.dto.EventReminderResponse;
import com.circleup.event.client.NotificationEventPublisher;
import com.circleup.event.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.event.domain.Event;
import com.circleup.event.domain.EventReminder;
import com.circleup.event.domain.EventReminderStatus;
import com.circleup.event.domain.EventRsvp;
import com.circleup.event.domain.EventStatus;
import com.circleup.event.domain.RsvpStatus;
import com.circleup.event.repository.EventReminderRepository;
import com.circleup.event.repository.EventRepository;
import com.circleup.event.repository.EventRsvpRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

/**
 * Durable, idempotent event reminder scheduling and delivery service.
 * Persists reminders in event_service.event_reminders so schedules survive restarts.
 */
@Service
public class EventReminderService {

    private static final Logger log = LoggerFactory.getLogger(EventReminderService.class);
    private static final int DEFAULT_MAX_ATTEMPTS = 3;

    private final EventReminderRepository reminderRepository;
    private final EventRepository eventRepository;
    private final EventRsvpRepository rsvpRepository;
    private final EventAccessPolicy accessPolicy;
    private final NotificationEventPublisher notificationPublisher;
    private final List<Integer> defaultOffsetsMinutes;

    @Autowired
    public EventReminderService(
            EventReminderRepository reminderRepository,
            EventRepository eventRepository,
            EventRsvpRepository rsvpRepository,
            EventAccessPolicy accessPolicy,
            ObjectProvider<NotificationEventPublisher> notificationPublisherProvider,
            @Value("${circleup.reminders.default-offsets-minutes:60}") String offsetsConfig
    ) {
        this(
                reminderRepository,
                eventRepository,
                rsvpRepository,
                accessPolicy,
                notificationPublisherProvider != null ? notificationPublisherProvider.getIfAvailable() : null,
                parseOffsets(offsetsConfig)
        );
    }

    public EventReminderService(
            EventReminderRepository reminderRepository,
            EventRepository eventRepository,
            EventRsvpRepository rsvpRepository,
            EventAccessPolicy accessPolicy,
            NotificationEventPublisher notificationPublisher,
            List<Integer> defaultOffsetsMinutes
    ) {
        this.reminderRepository = reminderRepository;
        this.eventRepository = eventRepository;
        this.rsvpRepository = rsvpRepository;
        this.accessPolicy = accessPolicy;
        this.notificationPublisher = notificationPublisher;
        this.defaultOffsetsMinutes = defaultOffsetsMinutes != null ? List.copyOf(defaultOffsetsMinutes) : List.of(60);
    }

    @Transactional
    public void scheduleDefaultReminders(Event event) {
        if (event == null || event.getStatus() == EventStatus.CANCELLED || event.getStartTime() == null) {
            return;
        }
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        for (int offsetMinutes : defaultOffsetsMinutes) {
            if (offsetMinutes <= 0) {
                continue;
            }
            OffsetDateTime scheduledFor = event.getStartTime().minusMinutes(offsetMinutes);
            if (!scheduledFor.isAfter(now)) {
                continue;
            }
            if (reminderRepository.existsByEventIdAndOffsetMinutesAndEventStartSnapshot(
                    event.getId(), offsetMinutes, event.getStartTime())) {
                continue;
            }
            reminderRepository.save(new EventReminder(
                    UUID.randomUUID(),
                    event.getId(),
                    event.getGroupId(),
                    offsetMinutes,
                    scheduledFor,
                    event.getStartTime(),
                    DEFAULT_MAX_ATTEMPTS,
                    now
            ));
        }
    }

    @Transactional
    public void rescheduleReminders(Event event) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        reminderRepository.cancelPendingByEventId(event.getId(), now);
        scheduleDefaultReminders(event);
    }

    @Transactional
    public void cancelPendingReminders(UUID eventId) {
        reminderRepository.cancelPendingByEventId(eventId, OffsetDateTime.now(ZoneOffset.UTC));
    }

    @Transactional(readOnly = true)
    public List<EventReminderResponse> getEventReminders(UUID actorUserId, UUID eventId) {
        Event event = eventRepository.findById(eventId)
                .orElseThrow(() -> new EventNotFoundException("Event not found: " + eventId));
        accessPolicy.assertCanAccessGroup(actorUserId, event.getGroupId());
        return reminderRepository.findAllByEventIdOrderByScheduledForAsc(eventId)
                .stream()
                .map(EventReminderResponse::from)
                .toList();
    }

    @Transactional
    public int processDueReminders(OffsetDateTime now) {
        List<EventReminder> due = reminderRepository.findDueReminders(EventReminderStatus.PENDING, now);
        int processed = 0;
        for (EventReminder reminder : due) {
            processed++;
            processSingle(reminder, now);
        }
        return processed;
    }

    private void processSingle(EventReminder reminder, OffsetDateTime now) {
        Event event = eventRepository.findById(reminder.getEventId()).orElse(null);
        if (event == null || event.getStatus() == EventStatus.CANCELLED) {
            reminder.markCancelled(now);
            reminderRepository.save(reminder);
            return;
        }
        if (event.getEndTime() != null && event.getEndTime().isBefore(now)) {
            reminder.markCancelled(now);
            reminderRepository.save(reminder);
            return;
        }
        if (!event.getStartTime().toInstant().equals(reminder.getEventStartSnapshot().toInstant())) {
            reminder.markCancelled(now);
            reminderRepository.save(reminder);
            return;
        }
        if (notificationPublisher == null) {
            reminder.recordFailure("PUBLISHER_UNAVAILABLE", now.plus(Duration.ofMinutes(5)), now);
            reminderRepository.save(reminder);
            return;
        }

        List<UUID> recipients = rsvpRepository.findAllByEventId(event.getId()).stream()
                .filter(rsvp -> rsvp.getStatus() == RsvpStatus.GOING || rsvp.getStatus() == RsvpStatus.MAYBE)
                .map(EventRsvp::getUserId)
                .filter(uid -> uid != null)
                .distinct()
                .toList();

        long startEpochSec = event.getStartTime().toInstant().getEpochSecond();
        try {
            for (UUID recipientId : recipients) {
                String dedupKey = "EVENT_REMINDER:" + event.getId() + ":" + reminder.getOffsetMinutes()
                        + ":" + startEpochSec + ":" + recipientId;
                notificationPublisher.publishAfterCommit(new NotificationPayload(
                        recipientId.toString(),
                        event.getCreatedByUserId().toString(),
                        NotificationType.EVENT_UPDATED,
                        "Upcoming event reminder",
                        "Reminder: \"" + event.getTitle() + "\" starts in " + reminder.getOffsetMinutes() + " minutes.",
                        NotificationReferenceType.EVENT,
                        event.getId().toString(),
                        event.getGroupId().toString(),
                        dedupKey
                ));
            }
            reminder.markSent(now);
            reminderRepository.save(reminder);
            log.info("Processed event reminder id={} eventId={} recipients={}",
                    reminder.getId(), event.getId(), recipients.size());
        } catch (RuntimeException ex) {
            int nextAttempt = reminder.getAttemptCount() + 1;
            long backoffMinutes = Math.min(30L, (long) Math.pow(2, nextAttempt));
            reminder.recordFailure(ex.getClass().getSimpleName(), now.plusMinutes(backoffMinutes), now);
            reminderRepository.save(reminder);
            log.warn("Event reminder delivery failed id={} attempt={} ({})",
                    reminder.getId(), nextAttempt, ex.getClass().getSimpleName());
        }
    }

    static List<Integer> parseOffsets(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of(60);
        }
        return Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .map(Integer::parseInt)
                .filter(n -> n > 0)
                .distinct()
                .sorted()
                .toList();
    }
}
