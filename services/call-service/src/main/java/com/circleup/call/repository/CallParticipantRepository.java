package com.circleup.call.repository;

import com.circleup.call.entity.CallParticipant;
import com.circleup.call.entity.ParticipantStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CallParticipantRepository extends JpaRepository<CallParticipant, UUID> {

	List<CallParticipant> findByCallIdOrderByJoinedAtAsc(UUID callId);

	Optional<CallParticipant> findByCallIdAndUserId(UUID callId, UUID userId);

	List<CallParticipant> findByCallIdAndStatus(UUID callId, ParticipantStatus status);

	List<CallParticipant> findByCallIdAndStatusIn(UUID callId, Collection<ParticipantStatus> statuses);

	List<CallParticipant> findByUserIdAndStatus(UUID userId, ParticipantStatus status);

	List<CallParticipant> findByUserIdOrderByCreatedAtDesc(UUID userId);

	long countByUserIdAndStatus(UUID userId, ParticipantStatus status);

	boolean existsByUserIdAndStatus(UUID userId, ParticipantStatus status);

	List<CallParticipant> findByStatusAndRingExpiresAtLessThanEqual(ParticipantStatus status, Instant cutoff);

	long countByCallIdAndStatus(UUID callId, ParticipantStatus status);

	@Modifying(clearAutomatically = true, flushAutomatically = true)
	@Query("""
			UPDATE CallParticipant p
			SET p.status = com.circleup.call.entity.ParticipantStatus.JOINED,
			    p.joinedAt = :now,
			    p.leftAt = NULL,
			    p.respondedAt = :now,
			    p.updatedAt = :now
			WHERE p.callId = :callId
			  AND p.userId = :userId
			  AND p.status = com.circleup.call.entity.ParticipantStatus.RINGING
			  AND (p.ringExpiresAt IS NULL OR p.ringExpiresAt > :now)
			""")
	int acceptIfRinging(
			@Param("callId") UUID callId,
			@Param("userId") UUID userId,
			@Param("now") Instant now
	);

	@Modifying(clearAutomatically = true, flushAutomatically = true)
	@Query("""
			UPDATE CallParticipant p
			SET p.status = com.circleup.call.entity.ParticipantStatus.DECLINED,
			    p.respondedAt = :now,
			    p.updatedAt = :now
			WHERE p.callId = :callId
			  AND p.userId = :userId
			  AND p.status = com.circleup.call.entity.ParticipantStatus.RINGING
			""")
	int declineIfRinging(
			@Param("callId") UUID callId,
			@Param("userId") UUID userId,
			@Param("now") Instant now
	);

	@Modifying(clearAutomatically = true, flushAutomatically = true)
	@Query("""
			UPDATE CallParticipant p
			SET p.status = com.circleup.call.entity.ParticipantStatus.MISSED,
			    p.updatedAt = :now
			WHERE p.callId = :callId
			  AND p.userId = :userId
			  AND p.status = com.circleup.call.entity.ParticipantStatus.RINGING
			  AND p.ringExpiresAt IS NOT NULL
			  AND p.ringExpiresAt <= :now
			""")
	int markMissedIfExpiredRinging(
			@Param("callId") UUID callId,
			@Param("userId") UUID userId,
			@Param("now") Instant now
	);

	@Modifying(clearAutomatically = true, flushAutomatically = true)
	@Query("""
			UPDATE CallParticipant p
			SET p.status = com.circleup.call.entity.ParticipantStatus.CANCELLED,
			    p.updatedAt = :now
			WHERE p.callId = :callId
			  AND p.status = com.circleup.call.entity.ParticipantStatus.RINGING
			""")
	int cancelAllRingingForCall(@Param("callId") UUID callId, @Param("now") Instant now);

	@Modifying(clearAutomatically = true, flushAutomatically = true)
	@Query("""
			UPDATE CallParticipant p
			SET p.status = com.circleup.call.entity.ParticipantStatus.LEFT,
			    p.leftAt = :now,
			    p.updatedAt = :now
			WHERE p.callId = :callId
			  AND p.status = com.circleup.call.entity.ParticipantStatus.JOINED
			""")
	int leaveAllJoinedForCall(@Param("callId") UUID callId, @Param("now") Instant now);

	@Modifying(clearAutomatically = true, flushAutomatically = true)
	@Query("""
			UPDATE CallParticipant p
			SET p.status = com.circleup.call.entity.ParticipantStatus.LEFT,
			    p.leftAt = :now,
			    p.updatedAt = :now
			WHERE p.callId = :callId
			  AND p.userId = :userId
			  AND p.status = com.circleup.call.entity.ParticipantStatus.JOINED
			""")
	int leaveIfJoined(
			@Param("callId") UUID callId,
			@Param("userId") UUID userId,
			@Param("now") Instant now
	);

	@Modifying(clearAutomatically = true, flushAutomatically = true)
	@Query("""
			UPDATE CallParticipant p
			SET p.status = com.circleup.call.entity.ParticipantStatus.JOINED,
			    p.joinedAt = :now,
			    p.leftAt = NULL,
			    p.updatedAt = :now
			WHERE p.callId = :callId
			  AND p.userId = :userId
			  AND p.status = com.circleup.call.entity.ParticipantStatus.LEFT
			""")
	int rejoinIfLeft(
			@Param("callId") UUID callId,
			@Param("userId") UUID userId,
			@Param("now") Instant now
	);
}
