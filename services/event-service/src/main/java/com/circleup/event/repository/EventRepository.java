package com.circleup.event.repository;

import com.circleup.event.domain.Event;
import com.circleup.event.domain.EventStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface EventRepository extends JpaRepository<Event, UUID>, JpaSpecificationExecutor<Event> {

    long countByStatus(EventStatus status);

    long countByStatusAndStartTimeGreaterThanEqual(EventStatus status, OffsetDateTime startTime);

    List<Event> findAllByGroupIdOrderByStartTimeAsc(UUID groupId);

    Optional<Event> findByIdAndGroupId(UUID id, UUID groupId);

    List<Event> findAllByCreatedByUserId(UUID userId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from Event e where e.id = :id")
    Optional<Event> findByIdForUpdate(@Param("id") UUID id);
}
