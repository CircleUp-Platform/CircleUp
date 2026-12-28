package com.circleup.event.repository;

import com.circleup.event.domain.EventReminder;
import com.circleup.event.domain.EventReminderStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public interface EventReminderRepository extends JpaRepository<EventReminder, UUID> {

    List<EventReminder> findAllByEventIdOrderByScheduledForAsc(UUID eventId);

    boolean existsByEventIdAndOffsetMinutesAndEventStartSnapshot(
            UUID eventId,
            int offsetMinutes,
            OffsetDateTime eventStartSnapshot
    );

    @Query("SELECT r FROM EventReminder r "
            + "WHERE r.status = :status AND r.scheduledFor <= :now AND r.nextAttemptAt <= :now "
            + "ORDER BY r.scheduledFor ASC")
    List<EventReminder> findDueReminders(
            @Param("status") EventReminderStatus status,
            @Param("now") OffsetDateTime now
    );

    @Modifying
    @Query("UPDATE EventReminder r SET r.status = 'CANCELLED', r.updatedAt = :now "
            + "WHERE r.eventId = :eventId AND r.status = 'PENDING'")
    int cancelPendingByEventId(@Param("eventId") UUID eventId, @Param("now") OffsetDateTime now);
}
