package com.circleup.auth.service;

import com.circleup.auth.dto.PlatformRuleDtos.CreateRuleRequest;
import com.circleup.auth.dto.PlatformRuleDtos.PlatformRuleAuditResponse;
import com.circleup.auth.dto.PlatformRuleDtos.PlatformRuleResponse;
import com.circleup.auth.dto.PlatformRuleDtos.ResolvedRuleResponse;
import com.circleup.auth.dto.PlatformRuleDtos.UpdateRuleRequest;
import com.circleup.auth.exception.InvalidAdminRequestException;
import com.circleup.auth.exception.RuleConflictException;
import com.circleup.auth.exception.RuleEvaluationUnavailableException;
import com.circleup.auth.exception.RuleNotFoundException;
import com.circleup.auth.model.PlatformRule;
import com.circleup.auth.model.PlatformRuleAuditLog;
import com.circleup.auth.model.RuleAuditAction;
import com.circleup.auth.model.RuleCategory;
import com.circleup.auth.model.RuleScopeType;
import com.circleup.auth.model.RuleValueType;
import com.circleup.auth.repository.PlatformRuleAuditLogRepository;
import com.circleup.auth.repository.PlatformRuleRepository;
import jakarta.persistence.criteria.Predicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Manages the database-backed Dynamic Admin Rules Catalog with immediate cache invalidation,
 * immutable change history, and scoped precedence resolution (ORGANIZATION > REGION > GLOBAL).
 *
 * Security invariants:
 * - No executable code or scripts are accepted or evaluated.
 * - On database failure during restricted rule evaluation, fails closed (503) rather than
 *   silently allowing restricted operations.
 */
@Service
public class PlatformRuleService {

	private static final Logger log = LoggerFactory.getLogger(PlatformRuleService.class);
	private static final Duration CACHE_TTL = Duration.ofSeconds(15);

	private final PlatformRuleRepository ruleRepository;
	private final PlatformRuleAuditLogRepository auditLogRepository;
	private final AtomicReference<CachedSnapshot> cache = new AtomicReference<>(null);

	private record CachedSnapshot(List<PlatformRule> rules, Instant loadedAt) {
		boolean isFresh(Instant now) {
			return loadedAt != null && Duration.between(loadedAt, now).compareTo(CACHE_TTL) < 0;
		}
	}

	public PlatformRuleService(
			PlatformRuleRepository ruleRepository,
			PlatformRuleAuditLogRepository auditLogRepository
	) {
		this.ruleRepository = ruleRepository;
		this.auditLogRepository = auditLogRepository;
	}

	@Transactional(readOnly = true)
	public List<PlatformRuleResponse> listRules(
			RuleCategory category,
			RuleScopeType scopeType,
			String scopeId,
			Boolean enabled,
			String search
	) {
		String normalizedScopeId = normalizeOptional(scopeId);
		String normalizedSearch = normalizeOptional(search);

		Specification<PlatformRule> spec = (root, query, cb) -> {
			List<Predicate> predicates = new ArrayList<>();
			if (category != null) {
				predicates.add(cb.equal(root.get("category"), category));
			}
			if (scopeType != null) {
				predicates.add(cb.equal(root.get("scopeType"), scopeType));
			}
			if (normalizedScopeId != null) {
				predicates.add(cb.equal(cb.lower(root.get("scopeId")), normalizedScopeId));
			}
			if (enabled != null) {
				predicates.add(cb.equal(root.get("enabled"), enabled));
			}
			if (normalizedSearch != null) {
				String pattern = "%" + escapeLike(normalizedSearch) + "%";
				predicates.add(cb.or(
						cb.like(cb.lower(root.get("ruleKey")), pattern, '\\'),
						cb.like(cb.lower(root.get("name")), pattern, '\\'),
						cb.like(cb.lower(root.get("description")), pattern, '\\')
				));
			}
			return cb.and(predicates.toArray(new Predicate[0]));
		};

		return ruleRepository.findAll(spec, Sort.by(Sort.Order.asc("category"), Sort.Order.asc("ruleKey"), Sort.Order.asc("scopeType")))
				.stream()
				.map(PlatformRuleResponse::from)
				.toList();
	}

	@Transactional(readOnly = true)
	public PlatformRuleResponse getRule(UUID id) {
		return PlatformRuleResponse.from(findRule(id));
	}

	@Transactional
	public PlatformRuleResponse createRule(UUID actingAdminId, CreateRuleRequest request) {
		String normalizedKey = request.ruleKey().trim().toLowerCase(Locale.ROOT);
		String normalizedScopeId = validateAndNormalizeScope(request.scopeType(), request.scopeId());
		validateBounds(request.valueType(), request.minValue(), request.maxValue());
		String validatedValue = validateValue(request.valueType(), request.value(), request.minValue(), request.maxValue());

		if (ruleRepository.findByKeyAndScope(normalizedKey, request.scopeType(), normalizedScopeId).isPresent()) {
			throw new RuleConflictException(
					"A rule with key '" + normalizedKey + "' already exists for scope " + request.scopeType()
							+ (normalizedScopeId != null ? " (" + normalizedScopeId + ")" : "") + "."
			);
		}

		Instant now = Instant.now();
		boolean initialEnabled = Boolean.TRUE.equals(request.enabled());
		PlatformRule rule = new PlatformRule(
				UUID.randomUUID(),
				normalizedKey,
				request.name().trim(),
				request.description().trim(),
				request.category(),
				request.valueType(),
				validatedValue,
				initialEnabled,
				request.scopeType(),
				normalizedScopeId,
				request.minValue(),
				request.maxValue(),
				actingAdminId,
				now
		);

		PlatformRule saved = ruleRepository.saveAndFlush(rule);
		recordAudit(saved, RuleAuditAction.CREATED, null, saved.getRuleValue(), null, saved.isEnabled(), actingAdminId, now);
		invalidateCache();
		return PlatformRuleResponse.from(saved);
	}

	@Transactional
	public PlatformRuleResponse updateRule(UUID actingAdminId, UUID id, UpdateRuleRequest request) {
		PlatformRule rule = findRule(id);
		validateBounds(rule.getValueType(), request.minValue(), request.maxValue());
		String validatedValue = validateValue(rule.getValueType(), request.value(), request.minValue(), request.maxValue());

		String prevValue = rule.getRuleValue();
		boolean prevEnabled = rule.isEnabled();
		Instant now = Instant.now();

		rule.applyUpdate(
				request.name().trim(),
				request.description().trim(),
				validatedValue,
				request.minValue(),
				request.maxValue(),
				actingAdminId,
				now
		);

		PlatformRule saved = ruleRepository.saveAndFlush(rule);
		recordAudit(saved, RuleAuditAction.UPDATED, prevValue, saved.getRuleValue(), prevEnabled, saved.isEnabled(), actingAdminId, now);
		invalidateCache();
		return PlatformRuleResponse.from(saved);
	}

	@Transactional
	public PlatformRuleResponse updateRuleStatus(UUID actingAdminId, UUID id, boolean enabled) {
		PlatformRule rule = findRule(id);
		boolean prevEnabled = rule.isEnabled();
		if (prevEnabled == enabled) {
			return PlatformRuleResponse.from(rule);
		}

		Instant now = Instant.now();
		rule.setEnabled(enabled, actingAdminId, now);
		PlatformRule saved = ruleRepository.saveAndFlush(rule);
		RuleAuditAction action = enabled ? RuleAuditAction.ENABLED : RuleAuditAction.DISABLED;
		recordAudit(saved, action, saved.getRuleValue(), saved.getRuleValue(), prevEnabled, enabled, actingAdminId, now);
		invalidateCache();
		return PlatformRuleResponse.from(saved);
	}

	@Transactional(readOnly = true)
	public List<PlatformRuleAuditResponse> getRuleHistory(UUID id) {
		findRule(id);
		return auditLogRepository.findAllByRuleIdOrderByCreatedAtDesc(id)
				.stream()
				.map(PlatformRuleAuditResponse::from)
				.toList();
	}

	/**
	 * Resolves the effective enabled rule using strict precedence:
	 * ORGANIZATION > REGION > GLOBAL.
	 * Fails closed with RuleEvaluationUnavailableException if the rule store is unreachable.
	 */
	@Transactional(readOnly = true)
	public ResolvedRuleResponse resolveRule(String ruleKey, String region, String organizationId) {
		if (ruleKey == null || ruleKey.isBlank()) {
			throw new InvalidAdminRequestException("ruleKey is required.");
		}
		String key = ruleKey.trim().toLowerCase(Locale.ROOT);
		String normRegion = normalizeOptional(region);
		String normOrg = normalizeOptional(organizationId);

		List<PlatformRule> allRules = loadCachedSnapshot();
		List<PlatformRule> enabledMatches = allRules.stream()
				.filter(r -> r.isEnabled() && key.equals(r.getRuleKey()))
				.toList();

		Optional<PlatformRule> selected = Optional.empty();
		if (normOrg != null) {
			selected = enabledMatches.stream()
					.filter(r -> r.getScopeType() == RuleScopeType.ORGANIZATION && normOrg.equals(r.getScopeId()))
					.findFirst();
		}
		if (selected.isEmpty() && normRegion != null) {
			selected = enabledMatches.stream()
					.filter(r -> r.getScopeType() == RuleScopeType.REGION && normRegion.equals(r.getScopeId()))
					.findFirst();
		}
		if (selected.isEmpty()) {
			selected = enabledMatches.stream()
					.filter(r -> r.getScopeType() == RuleScopeType.GLOBAL)
					.findFirst();
		}

		return selected
				.map(r -> new ResolvedRuleResponse(
						r.getRuleKey(),
						true,
						r.getScopeType(),
						r.getScopeId(),
						r.getValueType(),
						r.getRuleValue(),
						r.getVersion()
				))
				.orElseGet(() -> new ResolvedRuleResponse(key, false, null, null, null, null, null));
	}

	/**
	 * Helper for server-side boolean feature gates.
	 * Returns defaultWhenUnset only when no enabled rule exists; fails closed on DB error.
	 */
	@Transactional(readOnly = true)
	public boolean evaluateBoolean(String ruleKey, String region, String organizationId, boolean defaultWhenUnset) {
		ResolvedRuleResponse resolved = resolveRule(ruleKey, region, organizationId);
		if (!resolved.matched()) {
			return defaultWhenUnset;
		}
		if (resolved.valueType() != RuleValueType.BOOLEAN) {
			throw new InvalidAdminRequestException("Rule '" + ruleKey + "' is not a BOOLEAN rule.");
		}
		return Boolean.parseBoolean(resolved.value());
	}

	/**
	 * Forces immediate cache invalidation so subsequent evaluations see newly committed changes
	 * without restarting the service.
	 */
	public void invalidateCache() {
		cache.set(null);
	}

	private List<PlatformRule> loadCachedSnapshot() {
		Instant now = Instant.now();
		CachedSnapshot current = cache.get();
		if (current != null && current.isFresh(now)) {
			return current.rules();
		}
		try {
			List<PlatformRule> fresh = ruleRepository.findAll();
			cache.set(new CachedSnapshot(List.copyOf(fresh), now));
			return fresh;
		} catch (DataAccessException ex) {
			log.error("Failed to load platform rules from database; failing closed.", ex);
			throw new RuleEvaluationUnavailableException("Platform rules are temporarily unavailable.", ex);
		}
	}

	private PlatformRule findRule(UUID id) {
		return ruleRepository.findById(id)
				.orElseThrow(() -> new RuleNotFoundException("Rule not found: " + id));
	}

	private void recordAudit(
			PlatformRule rule,
			RuleAuditAction action,
			String previousValue,
			String newValue,
			Boolean previousEnabled,
			Boolean newEnabled,
			UUID actingAdminId,
			Instant now
	) {
		auditLogRepository.save(new PlatformRuleAuditLog(
				UUID.randomUUID(),
				rule.getId(),
				rule.getRuleKey(),
				rule.getScopeType(),
				rule.getScopeId(),
				action,
				previousValue,
				newValue,
				previousEnabled,
				newEnabled,
				rule.getVersion(),
				actingAdminId,
				now
		));
	}

	private static String validateAndNormalizeScope(RuleScopeType scopeType, String rawScopeId) {
		if (scopeType == RuleScopeType.GLOBAL) {
			if (rawScopeId != null && !rawScopeId.isBlank()) {
				throw new InvalidAdminRequestException("scopeId must be empty for GLOBAL rules.");
			}
			return null;
		}
		if (rawScopeId == null || rawScopeId.isBlank()) {
			throw new InvalidAdminRequestException("scopeId is required for " + scopeType + " rules.");
		}
		return rawScopeId.trim().toLowerCase(Locale.ROOT);
	}

	private static void validateBounds(RuleValueType valueType, Long minValue, Long maxValue) {
		if ((minValue != null || maxValue != null)
				&& valueType != RuleValueType.INTEGER
				&& valueType != RuleValueType.LONG) {
			throw new InvalidAdminRequestException("minValue and maxValue are supported only for INTEGER and LONG rules.");
		}
		if (minValue != null && maxValue != null && minValue > maxValue) {
			throw new InvalidAdminRequestException("minValue must be less than or equal to maxValue.");
		}
	}

	private static String validateValue(RuleValueType valueType, String rawValue, Long minValue, Long maxValue) {
		if (rawValue == null || rawValue.isBlank()) {
			throw new InvalidAdminRequestException("Rule value must not be blank.");
		}
		String trimmed = rawValue.trim();
		return switch (valueType) {
			case BOOLEAN -> {
				if (!"true".equalsIgnoreCase(trimmed) && !"false".equalsIgnoreCase(trimmed)) {
					throw new InvalidAdminRequestException("BOOLEAN rule value must be 'true' or 'false'.");
				}
				yield trimmed.toLowerCase(Locale.ROOT);
			}
			case INTEGER -> {
				int parsed;
				try {
					parsed = Integer.parseInt(trimmed);
				} catch (NumberFormatException ex) {
					throw new InvalidAdminRequestException("INTEGER rule value must be a valid integer.");
				}
				assertNumericBounds(parsed, minValue, maxValue);
				yield String.valueOf(parsed);
			}
			case LONG -> {
				long parsed;
				try {
					parsed = Long.parseLong(trimmed);
				} catch (NumberFormatException ex) {
					throw new InvalidAdminRequestException("LONG rule value must be a valid long integer.");
				}
				assertNumericBounds(parsed, minValue, maxValue);
				yield String.valueOf(parsed);
			}
			case STRING -> trimmed;
		};
	}

	private static void assertNumericBounds(long value, Long minValue, Long maxValue) {
		if (minValue != null && value < minValue) {
			throw new InvalidAdminRequestException("Rule value " + value + " is below minimum allowed " + minValue + ".");
		}
		if (maxValue != null && value > maxValue) {
			throw new InvalidAdminRequestException("Rule value " + value + " exceeds maximum allowed " + maxValue + ".");
		}
	}

	private static String normalizeOptional(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		return raw.trim().toLowerCase(Locale.ROOT);
	}

	private static String escapeLike(String value) {
		return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
	}
}
