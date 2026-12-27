package com.circleup.location.repository;

import com.circleup.location.entity.LocationShareSession;
import com.circleup.location.entity.ShareSessionStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface LocationShareSessionRepository extends JpaRepository<LocationShareSession, UUID> {

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("""
			SELECT s FROM LocationShareSession s
			WHERE s.groupId = :groupId AND s.userId = :userId AND s.status = 'ACTIVE'
			""")
	Optional<LocationShareSession> findActiveForUpdate(
			@Param("groupId") UUID groupId,
			@Param("userId") UUID userId
	);

	Optional<LocationShareSession> findByGroupIdAndUserIdAndStatus(
			UUID groupId,
			UUID userId,
			ShareSessionStatus status
	);

	List<LocationShareSession> findByGroupIdAndStatusAndExpiresAtAfterOrderByStartedAtAsc(
			UUID groupId,
			ShareSessionStatus status,
			Instant now
	);

	@Query("""
			SELECT s FROM LocationShareSession s
			WHERE s.status = 'ACTIVE' AND s.expiresAt <= :cutoff
			ORDER BY s.expiresAt ASC
			""")
	List<LocationShareSession> findExpiredActiveSessions(
			@Param("cutoff") Instant cutoff,
			Pageable pageable
	);

	@Modifying(clearAutomatically = true, flushAutomatically = true)
	@Query("""
			UPDATE LocationShareSession s
			SET s.status = 'EXPIRED',
				s.activeUserId = NULL,
				s.stoppedAt = :now,
				s.updatedAt = :now
			WHERE s.id = :id AND s.status = 'ACTIVE' AND s.expiresAt <= :now
			""")
	int markExpiredIfActive(@Param("id") UUID id, @Param("now") Instant now);
}
