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
 * Immutable audit record for every Dynamic Admin Rules Catalog mutation.
 */
@Entity
@Table(name = "platform_rule_audit_logs")
public class PlatformRuleAuditLog {

	@Id
	private UUID id;

	@Column(name = "rule_id", nullable = false)
	private UUID ruleId;

	@Column(name = "rule_key", nullable = false, length = 100)
	private String ruleKey;

	@Enumerated(EnumType.STRING)
	@Column(name = "scope_type", nullable = false, length = 24)
	private RuleScopeType scopeType;

	@Column(name = "scope_id", length = 100)
	private String scopeId;

	@Enumerated(EnumType.STRING)
	@Column(name = "action", nullable = false, length = 24)
	private RuleAuditAction action;

	@Column(name = "previous_value", length = 255)
	private String previousValue;

	@Column(name = "new_value", length = 255)
	private String newValue;

	@Column(name = "previous_enabled")
	private Boolean previousEnabled;

	@Column(name = "new_enabled")
	private Boolean newEnabled;

	@Column(name = "revision", nullable = false)
	private long revision;

	@Column(name = "actor_admin_id", nullable = false)
	private UUID actorAdminId;

	@Column(name = "created_at", nullable = false)
	private Instant createdAt;

	protected PlatformRuleAuditLog() {
	}

	public PlatformRuleAuditLog(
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
		this.id = id;
		this.ruleId = ruleId;
		this.ruleKey = ruleKey;
		this.scopeType = scopeType;
		this.scopeId = scopeId;
		this.action = action;
		this.previousValue = previousValue;
		this.newValue = newValue;
		this.previousEnabled = previousEnabled;
		this.newEnabled = newEnabled;
		this.revision = revision;
		this.actorAdminId = actorAdminId;
		this.createdAt = createdAt;
	}

	public UUID getId() { return id; }
	public UUID getRuleId() { return ruleId; }
	public String getRuleKey() { return ruleKey; }
	public RuleScopeType getScopeType() { return scopeType; }
	public String getScopeId() { return scopeId; }
	public RuleAuditAction getAction() { return action; }
	public String getPreviousValue() { return previousValue; }
	public String getNewValue() { return newValue; }
	public Boolean getPreviousEnabled() { return previousEnabled; }
	public Boolean getNewEnabled() { return newEnabled; }
	public long getRevision() { return revision; }
	public UUID getActorAdminId() { return actorAdminId; }
	public Instant getCreatedAt() { return createdAt; }
}
