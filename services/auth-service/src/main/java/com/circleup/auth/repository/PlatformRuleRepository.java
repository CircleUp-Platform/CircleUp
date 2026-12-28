package com.circleup.auth.repository;

import com.circleup.auth.model.PlatformRule;
import com.circleup.auth.model.RuleScopeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PlatformRuleRepository extends JpaRepository<PlatformRule, UUID>, JpaSpecificationExecutor<PlatformRule> {

	@Query("""
			SELECT r FROM PlatformRule r
			WHERE r.ruleKey = :ruleKey
			  AND r.scopeType = :scopeType
			  AND ((:scopeId IS NULL AND r.scopeId IS NULL) OR r.scopeId = :scopeId)
			""")
	Optional<PlatformRule> findByKeyAndScope(
			@Param("ruleKey") String ruleKey,
			@Param("scopeType") RuleScopeType scopeType,
			@Param("scopeId") String scopeId
	);

	List<PlatformRule> findAllByRuleKeyAndEnabledTrue(String ruleKey);
}
