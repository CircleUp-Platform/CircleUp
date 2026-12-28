package com.circleup.auth.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/**
 * Strongly-typed, database-backed platform rule managed through the Admin Portal.
 * Executable code or scripts are never stored or evaluated.
 */
@Entity
@Table(name = "platform_rules")
public class PlatformRule {

	@Id
	private UUID id;

	@Column(name = "rule_key", nullable = false, length = 100)
	private String ruleKey;

	@Column(name = "name", nullable = false, length = 160)
	private String name;

	@Column(name = "description", nullable = false, length = 500)
	private String description;

	@Enumerated(EnumType.STRING)
	@Column(name = "category", nullable = false, length = 32)
	private RuleCategory category;

	@Enumerated(EnumType.STRING)
	@Column(name = "value_type", nullable = false, length = 16)
	private RuleValueType valueType;

	@Column(name = "rule_value", nullable = false, length = 255)
	private String ruleValue;

	@Column(name = "enabled", nullable = false)
	private boolean enabled;

	@Enumerated(EnumType.STRING)
	@Column(name = "scope_type", nullable = false, length = 24)
	private RuleScopeType scopeType;

	@Column(name = "scope_id", length = 100)
	private String scopeId;

	@Column(name = "min_value")
	private Long minValue;

	@Column(name = "max_value")
	private Long maxValue;

	@Column(name = "version", nullable = false)
	private long version;

	@Column(name = "created_at", nullable = false)
	private Instant createdAt;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	@Column(name = "created_by_admin_id")
	private UUID createdByAdminId;

	@Column(name = "updated_by_admin_id")
	private UUID updatedByAdminId;

	protected PlatformRule() {
	}

	public PlatformRule(
			UUID id,
			String ruleKey,
			String name,
			String description,
			RuleCategory category,
			RuleValueType valueType,
			String ruleValue,
			boolean enabled,
			RuleScopeType scopeType,
			String scopeId,
			Long minValue,
			Long maxValue,
			UUID createdByAdminId,
			Instant now
	) {
		this.id = id;
		this.ruleKey = ruleKey;
		this.name = name;
		this.description = description;
		this.category = category;
		this.valueType = valueType;
		this.ruleValue = ruleValue;
		this.enabled = enabled;
		this.scopeType = scopeType;
		this.scopeId = scopeId;
		this.minValue = minValue;
		this.maxValue = maxValue;
		this.version = 1L;
		this.createdAt = now;
		this.updatedAt = now;
		this.createdByAdminId = createdByAdminId;
		this.updatedByAdminId = createdByAdminId;
	}

	public UUID getId() { return id; }
	public String getRuleKey() { return ruleKey; }
	public String getName() { return name; }
	public String getDescription() { return description; }
	public RuleCategory getCategory() { return category; }
	public RuleValueType getValueType() { return valueType; }
	public String getRuleValue() { return ruleValue; }
	public boolean isEnabled() { return enabled; }
	public RuleScopeType getScopeType() { return scopeType; }
	public String getScopeId() { return scopeId; }
	public Long getMinValue() { return minValue; }
	public Long getMaxValue() { return maxValue; }
	public long getVersion() { return version; }
	public Instant getCreatedAt() { return createdAt; }
	public Instant getUpdatedAt() { return updatedAt; }
	public UUID getCreatedByAdminId() { return createdByAdminId; }
	public UUID getUpdatedByAdminId() { return updatedByAdminId; }

	public void applyUpdate(
			String name,
			String description,
			String ruleValue,
			Long minValue,
			Long maxValue,
			UUID actingAdminId,
			Instant now
	) {
		this.name = name;
		this.description = description;
		this.ruleValue = ruleValue;
		this.minValue = minValue;
		this.maxValue = maxValue;
		this.version += 1L;
		this.updatedByAdminId = actingAdminId;
		this.updatedAt = now;
	}

	public void setEnabled(boolean enabled, UUID actingAdminId, Instant now) {
		this.enabled = enabled;
		this.version += 1L;
		this.updatedByAdminId = actingAdminId;
		this.updatedAt = now;
	}
}
