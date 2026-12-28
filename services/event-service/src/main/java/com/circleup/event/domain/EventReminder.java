package com.circleup.event.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(name = "event_reminders", schema = "event_service")
public class EventReminder {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "event_id", nullable = false, updatable = false)
    private UUID eventId;

    @Column(name = "group_id", nullable = false, updatable = false)
    private UUID groupId;

    @Column(name = "offset_minutes", nullable = false, updatable = false)
    private int offsetMinutes;

    @Column(name = "scheduled_for", nullable = false, updatable = false)
    private OffsetDateTime scheduledFor;

    @Column(name = "event_start_snapshot", nullable = false, updatable = false)
    private OffsetDateTime eventStartSnapshot;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 24)
    private EventReminderStatus status = EventReminderStatus.PENDING;

    @Column(name = "attempt_count", nullable = false)
    private int attemptCount = 0;

    @Column(name = "max_attempts", nullable = false, updatable = false)
    private int maxAttempts = 3;

    @Column(name = "next_attempt_at", nullable = false)
    private OffsetDateTime nextAttemptAt;

    @Column(name = "last_error", length = 255)
    private String lastError;

    @Column(name = "sent_at")
    private OffsetDateTime sentAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    protected EventReminder() {
    }

    public EventReminder(
            UUID id,
            UUID eventId,
            UUID groupId,
            int offsetMinutes,
            OffsetDateTime scheduledFor,
            OffsetDateTime eventStartSnapshot,
            int maxAttempts,
            OffsetDateTime now
    ) {
        this.id = id;
        this.eventId = eventId;
        this.groupId = groupId;
        this.offsetMinutes = offsetMinutes;
        this.scheduledFor = scheduledFor;
        this.eventStartSnapshot = eventStartSnapshot;
        this.status = EventReminderStatus.PENDING;
        this.attemptCount = 0;
        this.maxAttempts = Math.max(1, maxAttempts);
        this.nextAttemptAt = scheduledFor;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getEventId() { return eventId; }
    public UUID getGroupId() { return groupId; }
    public int getOffsetMinutes() { return offsetMinutes; }
    public OffsetDateTime getScheduledFor() { return scheduledFor; }
    public OffsetDateTime getEventStartSnapshot() { return eventStartSnapshot; }
    public EventReminderStatus getStatus() { return status; }
    public int getAttemptCount() { return attemptCount; }
    public int getMaxAttempts() { return maxAttempts; }
    public OffsetDateTime getNextAttemptAt() { return nextAttemptAt; }
    public String getLastError() { return lastError; }
    public OffsetDateTime getSentAt() { return sentAt; }
    public OffsetDateTime getCreatedAt() { return createdAt; }
    public OffsetDateTime getUpdatedAt() { return updatedAt; }

    public void markSent(OffsetDateTime now) {
        this.status = EventReminderStatus.SENT;
        this.attemptCount += 1;
        this.sentAt = now;
        this.lastError = null;
        this.updatedAt = now;
    }

    public void markCancelled(OffsetDateTime now) {
        if (this.status == EventReminderStatus.PENDING) {
            this.status = EventReminderStatus.CANCELLED;
            this.updatedAt = now;
        }
    }

    public void recordFailure(String errorCode, OffsetDateTime retryAt, OffsetDateTime now) {
        this.attemptCount += 1;
        this.lastError = errorCode != null && errorCode.length() > 255 ? errorCode.substring(0, 255) : errorCode;
        this.updatedAt = now;
        if (this.attemptCount >= this.maxAttempts) {
            this.status = EventReminderStatus.FAILED;
        } else {
            this.nextAttemptAt = retryAt;
        }
    }
}
