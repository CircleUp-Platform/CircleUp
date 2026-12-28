package com.circleup.auth.controller;

import com.circleup.auth.dto.GuardianConsentDtos.UserEligibilityResponse;
import com.circleup.auth.dto.PlatformRuleDtos.ResolvedRuleResponse;
import com.circleup.auth.service.GuardianConsentService;
import com.circleup.auth.service.PlatformRuleService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Internal-only service-to-service rule resolution endpoint (never routed via public Gateway).
 * Authenticates callers using a shared internal service token (constant-time compare)
 * and enforces a strict per-service rule-key allowlist.
 */
@RestController
@RequestMapping("/internal/rules")
public class InternalRuleController {

	public static final String TOKEN_HEADER = "X-Internal-Service-Token";
	public static final String CALLER_HEADER = "X-Caller-Service";

	private static final Map<String, Set<String>> CALLER_ALLOWED_KEYS = Map.of(
			"group-service", Set.of("group.size.min", "group.size.max", "group.join.min_age", "group.join.max_age"),
			"media-service", Set.of("media.image.max_size_bytes", "media.group.storage_quota_bytes"),
			"call-service", Set.of("feature.calls.enabled", "call.participants.max", "call.duration.max_minutes")
	);

	private final PlatformRuleService ruleService;
	private final GuardianConsentService consentService;
	private final String expectedToken;

	public InternalRuleController(
			PlatformRuleService ruleService,
			String expectedToken
	) {
		this(ruleService, null, expectedToken);
	}

	@Autowired
	public InternalRuleController(
			PlatformRuleService ruleService,
			@Autowired(required = false) GuardianConsentService consentService,
			@Value("${circleup.internal-rules.service-token:}") String expectedToken
	) {
		this.ruleService = ruleService;
		this.consentService = consentService;
		this.expectedToken = expectedToken != null ? expectedToken.trim() : "";
	}

	@GetMapping("/resolve")
	public ResponseEntity<?> resolveRule(
			@RequestHeader(value = TOKEN_HEADER, required = false) String suppliedToken,
			@RequestHeader(value = CALLER_HEADER, required = false) String callerService,
			@RequestParam String ruleKey,
			@RequestParam(required = false) String region,
			@RequestParam(required = false) String organizationId
	) {
		// Fail closed if internal service token is not configured
		if (expectedToken.isEmpty()) {
			return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
					.body(Map.of("code", "INTERNAL_RULES_DISABLED", "message", "Internal rule resolution token is not configured."));
		}

		// Constant-time token verification
		if (suppliedToken == null || !constantTimeEquals(expectedToken, suppliedToken.trim())) {
			return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
					.body(Map.of("code", "UNAUTHORIZED", "message", "Invalid internal service token."));
		}

		String normalizedCaller = callerService != null ? callerService.trim().toLowerCase() : "";
		String normalizedKey = ruleKey != null ? ruleKey.trim().toLowerCase() : "";
		Set<String> allowedKeys = CALLER_ALLOWED_KEYS.get(normalizedCaller);
		if (allowedKeys == null || !allowedKeys.contains(normalizedKey)) {
			return ResponseEntity.status(HttpStatus.FORBIDDEN)
					.body(Map.of("code", "FORBIDDEN", "message", "Caller service is not permitted to resolve the requested rule."));
		}

		ResolvedRuleResponse resolved = ruleService.resolveRule(normalizedKey, region, organizationId);
		return ResponseEntity.ok(resolved);
	}

	/**
	 * Internal-only age/consent eligibility check for Group Service.
	 * Returns calculated ageYears, isMinor, and guardianConsentStatus — never raw DOB or guardian contact.
	 */
	@GetMapping("/eligibility/{userId}")
	public ResponseEntity<?> resolveUserEligibility(
			@RequestHeader(value = TOKEN_HEADER, required = false) String suppliedToken,
			@RequestHeader(value = CALLER_HEADER, required = false) String callerService,
			@PathVariable UUID userId
	) {
		if (expectedToken.isEmpty()) {
			return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
					.body(Map.of("code", "INTERNAL_RULES_DISABLED", "message", "Internal rule resolution token is not configured."));
		}
		if (suppliedToken == null || !constantTimeEquals(expectedToken, suppliedToken.trim())) {
			return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
					.body(Map.of("code", "UNAUTHORIZED", "message", "Invalid internal service token."));
		}
		String normalizedCaller = callerService != null ? callerService.trim().toLowerCase() : "";
		if (!"group-service".equals(normalizedCaller)) {
			return ResponseEntity.status(HttpStatus.FORBIDDEN)
					.body(Map.of("code", "FORBIDDEN", "message", "Caller service is not permitted to query age eligibility."));
		}
		if (consentService == null) {
			return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
					.body(Map.of("code", "ELIGIBILITY_UNAVAILABLE", "message", "Age eligibility lookup is unavailable."));
		}
		UserEligibilityResponse eligibility = consentService.resolveUserEligibility(userId);
		return ResponseEntity.ok(eligibility);
	}

	private static boolean constantTimeEquals(String a, String b) {
		return MessageDigest.isEqual(
				a.getBytes(StandardCharsets.UTF_8),
				b.getBytes(StandardCharsets.UTF_8)
		);
	}
}
