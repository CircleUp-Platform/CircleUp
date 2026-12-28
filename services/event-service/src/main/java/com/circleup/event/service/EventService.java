package com.circleup.event.service;

import com.circleup.event.api.dto.CreateEventRequest;
import com.circleup.event.api.dto.EventResponse;
import com.circleup.event.api.dto.EventSummaryResponse;
import com.circleup.event.api.dto.UpdateEventRequest;
import com.circleup.event.client.NotificationEventPublisher;
import com.circleup.event.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.event.domain.Event;
import com.circleup.event.domain.EventRsvp;
import com.circleup.event.domain.EventStatus;
import com.circleup.event.domain.RsvpStatus;
import com.circleup.event.repository.EventRepository;
import com.circleup.event.repository.EventRsvpRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Service
@Transactional
public class EventService {

    private final EventRepository eventRepository;
    private final EventRsvpRepository eventRsvpRepository;
    private final EventAccessPolicy eventAccessPolicy;
    private final NotificationEventPublisher notificationPublisher;
    private final EventReminderService eventReminderService;
    private final com.circleup.event.client.GroupMembershipClient groupMembershipClient;

    @Autowired
    public EventService(
            EventRepository eventRepository,
            EventRsvpRepository eventRsvpRepository,
            EventAccessPolicy eventAccessPolicy,
            ObjectProvider<NotificationEventPublisher> notificationPublisherProvider,
            ObjectProvider<EventReminderService> eventReminderServiceProvider,
            ObjectProvider<com.circleup.event.client.GroupMembershipClient> groupMembershipClientProvider
    ) {
        this(
                eventRepository,
                eventRsvpRepository,
                eventAccessPolicy,
                notificationPublisherProvider != null ? notificationPublisherProvider.getIfAvailable() : null,
                eventReminderServiceProvider != null ? eventReminderServiceProvider.getIfAvailable() : null,
                groupMembershipClientProvider != null ? groupMembershipClientProvider.getIfAvailable() : null
        );
    }

    public EventService(
            EventRepository eventRepository,
            EventRsvpRepository eventRsvpRepository,
            EventAccessPolicy eventAccessPolicy
    ) {
        this(eventRepository, eventRsvpRepository, eventAccessPolicy, (NotificationEventPublisher) null, (EventReminderService) null, null);
    }

    public EventService(
            EventRepository eventRepository,
            EventRsvpRepository eventRsvpRepository,
            EventAccessPolicy eventAccessPolicy,
            NotificationEventPublisher notificationPublisher
    ) {
        this(eventRepository, eventRsvpRepository, eventAccessPolicy, notificationPublisher, null, null);
    }

    public EventService(
            EventRepository eventRepository,
            EventRsvpRepository eventRsvpRepository,
            EventAccessPolicy eventAccessPolicy,
            NotificationEventPublisher notificationPublisher,
            EventReminderService eventReminderService
    ) {
        this(eventRepository, eventRsvpRepository, eventAccessPolicy, notificationPublisher, eventReminderService, null);
    }

    public EventService(
            EventRepository eventRepository,
            EventRsvpRepository eventRsvpRepository,
            EventAccessPolicy eventAccessPolicy,
            NotificationEventPublisher notificationPublisher,
            EventReminderService eventReminderService,
            com.circleup.event.client.GroupMembershipClient groupMembershipClient
    ) {
        this.eventRepository = eventRepository;
        this.eventRsvpRepository = eventRsvpRepository;
        this.eventAccessPolicy = eventAccessPolicy;
        this.notificationPublisher = notificationPublisher;
        this.eventReminderService = eventReminderService;
        this.groupMembershipClient = groupMembershipClient;
    }

    public EventResponse createEvent(
            UUID actorUserId,
            CreateEventRequest request
    ) {
        eventAccessPolicy.assertCanAccessGroup(
                actorUserId,
                request.groupId()
        );

        validateSchedule(
                request.startTime(),
                request.endTime(),
                request.rsvpDeadline()
        );

        OffsetDateTime now = OffsetDateTime.now();

        Event event = new Event(
                UUID.randomUUID(),
                request.groupId(),
                request.title().trim(),
                request.description(),
                request.location(),
                request.startTime(),
                request.endTime(),
                request.rsvpDeadline(),
                request.maxAttendees(),
                actorUserId,
                now,
                now
        );

        Event saved = eventRepository.save(event);
        if (eventReminderService != null) {
            eventReminderService.scheduleDefaultReminders(saved);
        }
        // Notify other active group members post-commit (creator excluded, deterministic dedup key)
        if (notificationPublisher != null && groupMembershipClient != null) {
            List<UUID> recipients = groupMembershipClient.listGroupMemberIds(saved.getGroupId(), actorUserId).stream()
                    .filter(uid -> uid != null && !uid.equals(actorUserId))
                    .distinct()
                    .toList();
            for (UUID recipientId : recipients) {
                notificationPublisher.publishAfterCommit(new NotificationPayload(
                        recipientId.toString(),
                        actorUserId.toString(),
                        NotificationType.EVENT_CREATED,
                        "New event scheduled",
                        "A new event \"" + saved.getTitle() + "\" was scheduled for " + saved.getStartTime().toInstant() + ".",
                        NotificationReferenceType.EVENT,
                        saved.getId().toString(),
                        saved.getGroupId().toString(),
                        "EVENT_CREATED:" + saved.getId() + ":" + recipientId
                ));
            }
        }
        return toEventResponse(saved);
    }

    @Transactional(readOnly = true)
    public List<EventSummaryResponse> getGroupEvents(
            UUID actorUserId,
            UUID groupId
    ) {
        eventAccessPolicy.assertCanAccessGroup(actorUserId, groupId);

        return eventRepository
                .findAllByGroupIdOrderByStartTimeAsc(groupId)
                .stream()
                .map(this::toSummaryResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public EventResponse getEvent(
            UUID actorUserId,
            UUID eventId
    ) {
        Event event = findEvent(eventId);

        eventAccessPolicy.assertCanAccessGroup(
                actorUserId,
                event.getGroupId()
        );

        return toEventResponse(event);
    }

    public EventResponse updateEvent(
            UUID actorUserId,
            UUID eventId,
            UpdateEventRequest request
    ) {
        Event event = eventRepository.findByIdForUpdate(eventId)
                .orElseThrow(() -> new EventNotFoundException("Event not found: " + eventId));

        eventAccessPolicy.assertCanManageEvent(
                actorUserId,
                event.getGroupId(),
                event.getCreatedByUserId()
        );

        if (event.getStatus() == EventStatus.CANCELLED) {
            throw new EventRuleException(
                    "A cancelled event cannot be updated."
            );
        }

        validateSchedule(
                request.startTime(),
                request.endTime(),
                request.rsvpDeadline()
        );

        if (request.maxAttendees() != null) {
            long goingCount = eventRsvpRepository.countByEventIdAndStatus(eventId, RsvpStatus.GOING);
            if (request.maxAttendees() < goingCount) {
                throw new EventConflictException(
                        "Maximum attendees (" + request.maxAttendees()
                                + ") cannot be less than current confirmed GOING RSVPs (" + goingCount + ")."
                );
            }
        }

        String nextTitle = request.title().trim();
        boolean startTimeChanged = !isSameInstant(event.getStartTime(), request.startTime());
        boolean changed = !Objects.equals(event.getTitle(), nextTitle)
                || !Objects.equals(event.getDescription(), request.description())
                || !Objects.equals(event.getLocation(), request.location())
                || startTimeChanged
                || !isSameInstant(event.getEndTime(), request.endTime())
                || !isSameInstant(event.getRsvpDeadline(), request.rsvpDeadline())
                || !Objects.equals(event.getMaxAttendees(), request.maxAttendees());

        event.updateDetails(
                nextTitle,
                request.description(),
                request.location(),
                request.startTime(),
                request.endTime(),
                request.rsvpDeadline(),
                request.maxAttendees()
        );

        event.updateUpdatedAt(OffsetDateTime.now());
        Event saved = eventRepository.save(event);

        if (startTimeChanged && eventReminderService != null) {
            eventReminderService.rescheduleReminders(saved);
        }

        // Suppress no-op updates; notify existing RSVP participants excluding the actor post-commit
        if (changed && notificationPublisher != null) {
            long eventEpochMs = Instant.now().toEpochMilli();
            List<UUID> recipients = eventRsvpRepository.findAllByEventId(eventId).stream()
                    .map(EventRsvp::getUserId)
                    .filter(uid -> uid != null && !uid.equals(actorUserId))
                    .distinct()
                    .toList();
            for (UUID recipientId : recipients) {
                notificationPublisher.publishAfterCommit(new NotificationPayload(
                        recipientId.toString(),
                        actorUserId.toString(),
                        NotificationType.EVENT_UPDATED,
                        "Event updated",
                        "An event you participate in has been updated.",
                        NotificationReferenceType.EVENT,
                        saved.getId().toString(),
                        saved.getGroupId().toString(),
                        "EVENT_UPDATED:" + saved.getId() + ":" + recipientId + ":" + eventEpochMs
                ));
            }
        }

        return toEventResponse(saved);
    }

    public EventResponse cancelEvent(
            UUID actorUserId,
            UUID eventId
    ) {
        Event event = findEvent(eventId);

        eventAccessPolicy.assertCanManageEvent(
                actorUserId,
                event.getGroupId(),
                event.getCreatedByUserId()
        );

        if (event.getStatus() == EventStatus.CANCELLED) {
            throw new EventConflictException(
                    "This event is already cancelled."
            );
        }

        event.cancel();
        event.updateUpdatedAt(OffsetDateTime.now());
        Event saved = eventRepository.save(event);

        if (eventReminderService != null) {
            eventReminderService.cancelPendingReminders(saved.getId());
        }

        // Notify GOING and MAYBE RSVP participants excluding the canceller post-commit
        if (notificationPublisher != null) {
            List<UUID> recipients = eventRsvpRepository.findAllByEventId(eventId).stream()
                    .filter(rsvp -> rsvp.getStatus() == RsvpStatus.GOING || rsvp.getStatus() == RsvpStatus.MAYBE)
                    .map(EventRsvp::getUserId)
                    .filter(uid -> uid != null && !uid.equals(actorUserId))
                    .distinct()
                    .toList();
            for (UUID recipientId : recipients) {
                notificationPublisher.publishAfterCommit(new NotificationPayload(
                        recipientId.toString(),
                        actorUserId.toString(),
                        NotificationType.EVENT_CANCELLED,
                        "Event cancelled",
                        "An event you participate in has been cancelled.",
                        NotificationReferenceType.EVENT,
                        saved.getId().toString(),
                        saved.getGroupId().toString(),
                        "EVENT_CANCELLED:" + saved.getId() + ":" + recipientId
                ));
            }
        }

        return toEventResponse(saved);
    }

    private static boolean isSameInstant(OffsetDateTime a, OffsetDateTime b) {
        if (a == null && b == null) {
            return true;
        }
        if (a == null || b == null) {
            return false;
        }
        return a.isEqual(b);
    }

    private Event findEvent(UUID eventId) {
        return eventRepository.findById(eventId)
                .orElseThrow(() -> new EventNotFoundException(
                        "Event not found: " + eventId
                ));
    }

    private void validateSchedule(
            OffsetDateTime startTime,
            OffsetDateTime endTime,
            OffsetDateTime rsvpDeadline
    ) {
        OffsetDateTime now = OffsetDateTime.now();

        if (!startTime.isAfter(now)) {
            throw new EventRuleException(
                    "Event start time must be in the future."
            );
        }

        if (endTime != null && !endTime.isAfter(startTime)) {
            throw new EventRuleException(
                    "Event end time must be after its start time."
            );
        }

        if (rsvpDeadline != null
                && !rsvpDeadline.isBefore(startTime)) {
            throw new EventRuleException(
                    "RSVP deadline must be before the event start time."
            );
        }
    }

    private EventResponse toEventResponse(Event event) {
        return new EventResponse(
                event.getId(),
                event.getGroupId(),
                event.getTitle(),
                event.getDescription(),
                event.getLocation(),
                event.getStartTime(),
                event.getEndTime(),
                event.getRsvpDeadline(),
                event.getMaxAttendees(),
                event.getCreatedByUserId(),
                event.getStatus(),
                event.getCreatedAt(),
                event.getUpdatedAt()
        );
    }

    private EventSummaryResponse toSummaryResponse(Event event) {
        return new EventSummaryResponse(
                event.getId(),
                event.getGroupId(),
                event.getTitle(),
                event.getLocation(),
                event.getStartTime(),
                event.getEndTime(),
                event.getMaxAttendees(),
                event.getStatus()
        );
    }
}
