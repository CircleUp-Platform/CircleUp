package com.circleup.auth.repository;

import com.circleup.auth.model.GuardianConsent;
import com.circleup.auth.model.GuardianConsentStatus;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GuardianConsentRepository extends JpaRepository<GuardianConsent, UUID> {

	Optional<GuardianConsent> findByMinorUserId(UUID minorUserId);

	List<GuardianConsent> findAllByOrderByCreatedAtDesc();

	List<GuardianConsent> findAllByStatusOrderByCreatedAtDesc(GuardianConsentStatus status);

	long countByStatus(GuardianConsentStatus status);
}
