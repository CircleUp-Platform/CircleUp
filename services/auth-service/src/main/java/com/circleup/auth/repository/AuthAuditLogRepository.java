package com.circleup.auth.repository;

import com.circleup.auth.model.AuthAuditEventType;
import com.circleup.auth.model.AuthAuditLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;
import java.util.UUID;

/**
 * Repository for immutable security audit logs in auth.audit_logs.
 */
public interface AuthAuditLogRepository
		extends JpaRepository<AuthAuditLog, UUID>, JpaSpecificationExecutor<AuthAuditLog> {

	List<AuthAuditLog> findByEventTypeOrderByEventTimestampDesc(AuthAuditEventType eventType);

	List<AuthAuditLog> findByUserIdOrderByEventTimestampDesc(UUID userId);
}
