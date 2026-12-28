package com.circleup.auth.dto;

import com.circleup.auth.model.PlatformRule;
import com.circleup.auth.model.PlatformRuleAuditLog;
import com.circleup.auth.model.RuleAuditAction;
import com.circleup.auth.model.RuleCategory;
import com.circleup.auth.model.RuleScopeType;
import com.circleup.auth.model.RuleValueType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

/**
 * Request/response DTOs for the Dynamic Admin Rules Catalog API.
 */
public final class PlatformRuleDtos {

	private PlatformRuleDtos() {
	}

	public record CreateRuleRequest(
			@NotBlank(message = "ruleKey is required")
			@Size(max = 100, message = "ruleKey must not exceed 100 characters")
			@Pattern(regexp = "^[a-z0-9][a-z0-9._-]{1,99}$", message = "ruleKey must use lowercase letters, digits, '.', '_', or '-'")
			String ruleKey,

			@NotBlank(message = "name is required")
			@Size(max = 160, message = "name must not exceed 160 characters")
			String name,

			@NotBlank(message = "description is required")
			@Size(max = 500, message = "description must not exceed 500 characters")
			String description,

			@NotNull(message = "category is required")
			RuleCategory category,

			@NotNull(message = "valueType is required")
			RuleValueType valueType,

			@NotBlank(message = "value is required")
			@Size(max = 255, message = "value must not exceed 255 characters")
			String value,

			Boolean enabled,

			@NotNull(message = "scopeType is required")
			RuleScopeType scopeType,

			@Size(max = 100, message = "scopeId must not exceed 100 characters")
			String scopeId,

			Long minValue,
			Long maxValue
	) {
	}

	public record UpdateRuleRequest(
			@NotBlank(message = "name is required")
			@Size(max = 160, message = "name must not exceed 160 characters")
			String name,

			@NotBlank(message = "description is required")
			@Size(max = 500, message = "description must not exceed 500 characters")
			String description,

			@NotBlank(message = "value is required")
			@Size(max = 255, message = "value must not exceed 255 characters")
			String value,

			Long minValue,
			Long maxValue
	) {
	}

	public record UpdateRuleStatusRequest(
			@NotNull(message = "enabled is required")
			Boolean enabled
	) {
	}

	public record PlatformRuleResponse(
			UUID id,
			String ruleKey,
			String name,
			String description,
			RuleCategory category,
			RuleValueType valueType,
			String value,
			boolean enabled,
			RuleScopeType scopeType,
			String scopeId,
			Long minValue,
			Long maxValue,
			long version,
			Instant createdAt,
			Instant updatedAt,
			UUID createdByAdminId,
			UUID updatedByAdminId
	) {
		public static PlatformRuleResponse from(PlatformRule rule) {
			return new PlatformRuleResponse(
					rule.getId(),
					rule.getRuleKey(),
					rule.getName(),
					rule.getDescription(),
					rule.getCategory(),
					rule.getValueType(),
					rule.getRuleValue(),
					rule.isEnabled(),
					rule.getScopeType(),
					rule.getScopeId(),
					rule.getMinValue(),
					rule.getMaxValue(),
					rule.getVersion(),
					rule.getCreatedAt(),
					rule.getUpdatedAt(),
					rule.getCreatedByAdminId(),
					rule.getUpdatedByAdminId()
			);
		}
	}

	public record PlatformRuleAuditResponse(
			UUID id,
			UUID ruleId,
			String ruleKey,
			RuleScopeType scopeType,
			String scopeId,
			RuleAuditAction action,
			String previousValue,
			String newValue,
			Boolean previousEnabled,
			Boolean newEnabled,
			long revision,
			UUID actorAdminId,
			Instant createdAt
	) {
		public static PlatformRuleAuditResponse from(PlatformRuleAuditLog log) {
			return new PlatformRuleAuditResponse(
					log.getId(),
					log.getRuleId(),
					log.getRuleKey(),
					log.getScopeType(),
					log.getScopeId(),
					log.getAction(),
					log.getPreviousValue(),
					log.getNewValue(),
					log.getPreviousEnabled(),
					log.getNewEnabled(),
					log.getRevision(),
					log.getActorAdminId(),
					log.getCreatedAt()
			);
		}
	}

	public record ResolvedRuleResponse(
			String ruleKey,
			boolean matched,
			RuleScopeType matchedScope,
			String matchedScopeId,
			RuleValueType valueType,
			String value,
			Long version
	) {
	}
}
