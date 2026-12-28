package com.circleup.auth.repository;

import com.circleup.auth.model.GuardianConsentToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface GuardianConsentTokenRepository extends JpaRepository<GuardianConsentToken, UUID> {

	Optional<GuardianConsentToken> findByTokenHash(String tokenHash);

	@Modifying
	@Query("UPDATE GuardianConsentToken t SET t.revokedAt = :now "
			+ "WHERE t.consentId = :consentId AND t.usedAt IS NULL AND t.revokedAt IS NULL")
	int revokeActiveForConsent(@Param("consentId") UUID consentId, @Param("now") Instant now);

	@Modifying
	@Query("UPDATE GuardianConsentToken t SET t.usedAt = :now, t.actionTaken = :action "
			+ "WHERE t.id = :id AND t.usedAt IS NULL AND t.revokedAt IS NULL AND t.expiresAt > :now")
	int consumeAtomically(@Param("id") UUID id, @Param("action") String action, @Param("now") Instant now);
}
