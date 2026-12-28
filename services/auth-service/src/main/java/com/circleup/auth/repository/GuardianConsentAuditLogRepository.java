package com.circleup.auth.repository;

import com.circleup.auth.model.GuardianConsentAuditLog;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface GuardianConsentAuditLogRepository extends JpaRepository<GuardianConsentAuditLog, UUID> {

	List<GuardianConsentAuditLog> findAllByConsentIdOrderByCreatedAtDesc(UUID consentId);
}
