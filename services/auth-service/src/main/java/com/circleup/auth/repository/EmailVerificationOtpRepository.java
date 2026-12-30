package com.circleup.auth.repository;

import com.circleup.auth.model.EmailVerificationOtp;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface EmailVerificationOtpRepository extends JpaRepository<EmailVerificationOtp, UUID> {

	Optional<EmailVerificationOtp> findTopByUserIdOrderByCreatedAtDesc(UUID userId);

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("""
			SELECT o
			FROM EmailVerificationOtp o
			WHERE o.user.id = :userId
			ORDER BY o.createdAt DESC
			""")
	List<EmailVerificationOtp> findLatestByUserIdForUpdate(@Param("userId") UUID userId, Pageable pageable);

	long countByUserIdAndCreatedAtAfter(UUID userId, Instant since);

	@Modifying(flushAutomatically = true, clearAutomatically = true)
	@Query("""
			UPDATE EmailVerificationOtp o
			SET o.invalidatedAt = :now
			WHERE o.user.id = :userId
			  AND o.consumedAt IS NULL
			  AND o.invalidatedAt IS NULL
			""")
	int invalidateActiveOtpsForUser(@Param("userId") UUID userId, @Param("now") Instant now);
}
