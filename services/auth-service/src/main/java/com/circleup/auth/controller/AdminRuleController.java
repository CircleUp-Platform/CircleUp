package com.circleup.auth.controller;

import com.circleup.auth.dto.ApiErrorResponse;
import com.circleup.auth.dto.PlatformRuleDtos.CreateRuleRequest;
import com.circleup.auth.dto.PlatformRuleDtos.PlatformRuleAuditResponse;
import com.circleup.auth.dto.PlatformRuleDtos.PlatformRuleResponse;
import com.circleup.auth.dto.PlatformRuleDtos.ResolvedRuleResponse;
import com.circleup.auth.dto.PlatformRuleDtos.UpdateRuleRequest;
import com.circleup.auth.dto.PlatformRuleDtos.UpdateRuleStatusRequest;
import com.circleup.auth.exception.InvalidCredentialsException;
import com.circleup.auth.model.RuleCategory;
import com.circleup.auth.model.RuleScopeType;
import com.circleup.auth.service.PlatformRuleService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Administrative endpoints for managing the Dynamic Admin Rules Catalog.
 * Protected by ROLE_ADMIN via both SecurityConfig and @PreAuthorize.
 */
@RestController
@RequestMapping("/api/admin/rules")
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Admin Rules Catalog", description = "ROLE_ADMIN endpoints for managing dynamic platform rules and audit history")
@SecurityRequirement(name = "bearerAuth")
public class AdminRuleController {

	private final PlatformRuleService ruleService;

	public AdminRuleController(PlatformRuleService ruleService) {
		this.ruleService = ruleService;
	}

	@GetMapping
	@Operation(summary = "List platform rules", description = "Lists dynamic rules with optional category, scope, enabled, and search filters.")
	public ResponseEntity<List<PlatformRuleResponse>> listRules(
			@RequestParam(required = false) RuleCategory category,
			@RequestParam(required = false) RuleScopeType scopeType,
			@RequestParam(required = false) String scopeId,
			@RequestParam(required = false) Boolean enabled,
			@RequestParam(required = false) String search
	) {
		return ResponseEntity.ok(ruleService.listRules(category, scopeType, scopeId, enabled, search));
	}

	@GetMapping("/resolve")
	@Operation(summary = "Preview effective rule resolution", description = "Evaluates ORGANIZATION > REGION > GLOBAL precedence for the given rule key.")
	public ResponseEntity<ResolvedRuleResponse> resolveRule(
			@RequestParam String ruleKey,
			@RequestParam(required = false) String region,
			@RequestParam(required = false) String organizationId
	) {
		return ResponseEntity.ok(ruleService.resolveRule(ruleKey, region, organizationId));
	}

	@GetMapping("/{id}")
	@Operation(summary = "Get platform rule by ID")
	@ApiResponses({
			@ApiResponse(responseCode = "200", description = "Rule retrieved"),
			@ApiResponse(responseCode = "404", description = "Rule not found", content = @Content(schema = @Schema(implementation = ApiErrorResponse.class)))
	})
	public ResponseEntity<PlatformRuleResponse> getRule(@PathVariable UUID id) {
		return ResponseEntity.ok(ruleService.getRule(id));
	}

	@PostMapping
	@Operation(summary = "Create platform rule")
	@ApiResponses({
			@ApiResponse(responseCode = "201", description = "Rule created"),
			@ApiResponse(responseCode = "400", description = "Invalid rule definition", content = @Content(schema = @Schema(implementation = ApiErrorResponse.class))),
			@ApiResponse(responseCode = "409", description = "Duplicate rule key/scope", content = @Content(schema = @Schema(implementation = ApiErrorResponse.class)))
	})
	public ResponseEntity<PlatformRuleResponse> createRule(
			@Valid @RequestBody CreateRuleRequest request,
			Authentication authentication
	) {
		UUID adminId = requireAdminUserId(authentication);
		return ResponseEntity.status(HttpStatus.CREATED).body(ruleService.createRule(adminId, request));
	}

	@PutMapping("/{id}")
	@Operation(summary = "Update platform rule")
	@ApiResponses({
			@ApiResponse(responseCode = "200", description = "Rule updated"),
			@ApiResponse(responseCode = "400", description = "Invalid rule value or bounds", content = @Content(schema = @Schema(implementation = ApiErrorResponse.class))),
			@ApiResponse(responseCode = "404", description = "Rule not found", content = @Content(schema = @Schema(implementation = ApiErrorResponse.class)))
	})
	public ResponseEntity<PlatformRuleResponse> updateRule(
			@PathVariable UUID id,
			@Valid @RequestBody UpdateRuleRequest request,
			Authentication authentication
	) {
		UUID adminId = requireAdminUserId(authentication);
		return ResponseEntity.ok(ruleService.updateRule(adminId, id, request));
	}

	@PatchMapping("/{id}/status")
	@Operation(summary = "Enable or disable a platform rule")
	public ResponseEntity<PlatformRuleResponse> updateRuleStatus(
			@PathVariable UUID id,
			@Valid @RequestBody UpdateRuleStatusRequest request,
			Authentication authentication
	) {
		UUID adminId = requireAdminUserId(authentication);
		return ResponseEntity.ok(ruleService.updateRuleStatus(adminId, id, Boolean.TRUE.equals(request.enabled())));
	}

	@GetMapping("/{id}/history")
	@Operation(summary = "List immutable change history for a rule")
	public ResponseEntity<List<PlatformRuleAuditResponse>> getRuleHistory(@PathVariable UUID id) {
		return ResponseEntity.ok(ruleService.getRuleHistory(id));
	}

	private static UUID requireAdminUserId(Authentication authentication) {
		if (authentication == null || authentication.getPrincipal() == null) {
			throw new InvalidCredentialsException("Authentication is required.");
		}
		try {
			return UUID.fromString(authentication.getPrincipal().toString());
		} catch (IllegalArgumentException ex) {
			throw new InvalidCredentialsException("Authentication is required.");
		}
	}
}
