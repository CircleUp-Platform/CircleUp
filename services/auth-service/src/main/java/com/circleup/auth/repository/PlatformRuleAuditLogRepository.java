package com.circleup.auth.repository;

import com.circleup.auth.model.PlatformRuleAuditLog;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface PlatformRuleAuditLogRepository extends JpaRepository<PlatformRuleAuditLog, UUID> {

	List<PlatformRuleAuditLog> findAllByRuleIdOrderByCreatedAtDesc(UUID ruleId);
}
