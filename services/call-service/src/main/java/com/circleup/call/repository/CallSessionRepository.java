package com.circleup.call.repository;

import com.circleup.call.entity.CallSession;
import com.circleup.call.entity.CallStatus;
import com.circleup.call.entity.CallType;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CallSessionRepository extends JpaRepository<CallSession, UUID>, JpaSpecificationExecutor<CallSession> {

	long countByStatus(CallStatus status);

	long countByCallType(CallType callType);

	List<CallSession> findByGroupIdOrderByCreatedAtDesc(UUID groupId);

	List<CallSession> findByConversationIdOrderByCreatedAtDesc(UUID conversationId);

	Optional<CallSession> findFirstByGroupIdAndStatus(UUID groupId, CallStatus status);

	Optional<CallSession> findFirstByGroupIdAndEventIdAndStatus(UUID groupId, UUID eventId, CallStatus status);

	Optional<CallSession> findFirstByGroupIdAndEventIdOrderByStartedAtDesc(UUID groupId, UUID eventId);

	java.util.List<CallSession> findAllByStatus(CallStatus status);

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("SELECT s FROM CallSession s WHERE s.id = :callId")
	Optional<CallSession> findByIdForUpdate(@Param("callId") UUID callId);

	@Modifying(clearAutomatically = true, flushAutomatically = true)
	@Query("""
			UPDATE CallSession s
			SET s.status = com.circleup.call.entity.CallStatus.ENDED,
			    s.activeGroupId = NULL,
			    s.endedAt = :now,
			    s.endedByUserId = :actorUserId,
			    s.updatedAt = :now
			WHERE s.id = :callId
			  AND s.status = com.circleup.call.entity.CallStatus.ACTIVE
			""")
	int endIfActive(
			@Param("callId") UUID callId,
			@Param("actorUserId") UUID actorUserId,
			@Param("now") Instant now
	);
}
