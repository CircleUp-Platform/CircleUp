package com.circleup.auth.controller;

import com.circleup.auth.dto.GuardianConsentDtos.ConsentActionRequest;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianConsentAuditResponse;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianConsentResponse;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianConsentSummaryResponse;
import com.circleup.auth.dto.GuardianConsentDtos.VerifyGuardianConsentRequest;
import com.circleup.auth.exception.InvalidCredentialsException;
import com.circleup.auth.model.GuardianConsentStatus;
import com.circleup.auth.service.GuardianConsentService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * ROLE_ADMIN-only endpoints for reviewing minor-account guardian consent records.
 * Exposes masked contact references only; never exposes raw DOB or guardian contact info.
 */
@RestController
@RequestMapping("/api/admin/guardian-consents")
@PreAuthorize("hasRole('ADMIN')")
public class AdminGuardianConsentController {

	private final GuardianConsentService consentService;

	public AdminGuardianConsentController(GuardianConsentService consentService) {
		this.consentService = consentService;
	}

	@GetMapping
	public ResponseEntity<List<GuardianConsentResponse>> listConsents(
			@RequestParam(required = false) GuardianConsentStatus status
	) {
		return ResponseEntity.ok(consentService.listConsents(status));
	}

	@GetMapping("/summary")
	public ResponseEntity<GuardianConsentSummaryResponse> getSummary() {
		return ResponseEntity.ok(consentService.getSummary());
	}

	@GetMapping("/{id}/history")
	public ResponseEntity<List<GuardianConsentAuditResponse>> getHistory(@PathVariable UUID id) {
		return ResponseEntity.ok(consentService.getHistory(id));
	}

	@PostMapping("/{id}/verify")
	public ResponseEntity<GuardianConsentResponse> verifyConsent(
			@PathVariable UUID id,
			@Valid @RequestBody VerifyGuardianConsentRequest request,
			Authentication authentication
	) {
		UUID actorId = requireAdminId(authentication);
		return ResponseEntity.ok(consentService.verifyConsent(
				id, actorId, request.verificationEvidenceRef(), request.note()
		));
	}

	@PostMapping("/{id}/reject")
	public ResponseEntity<GuardianConsentResponse> rejectConsent(
			@PathVariable UUID id,
			@Valid @RequestBody(required = false) ConsentActionRequest request,
			Authentication authentication
	) {
		UUID actorId = requireAdminId(authentication);
		String note = request != null ? request.note() : null;
		return ResponseEntity.ok(consentService.rejectConsent(id, actorId, note));
	}

	@PostMapping("/{id}/revoke")
	public ResponseEntity<GuardianConsentResponse> revokeConsent(
			@PathVariable UUID id,
			@Valid @RequestBody(required = false) ConsentActionRequest request,
			Authentication authentication
	) {
		UUID actorId = requireAdminId(authentication);
		String note = request != null ? request.note() : null;
		return ResponseEntity.ok(consentService.revokeConsent(id, actorId, note));
	}

	private static UUID requireAdminId(Authentication authentication) {
		if (authentication == null || !authentication.isAuthenticated() || authentication.getName() == null) {
			throw new InvalidCredentialsException("Authentication is required.");
		}
		try {
			return UUID.fromString(authentication.getName());
		} catch (IllegalArgumentException ex) {
			throw new InvalidCredentialsException("Authentication is required.");
		}
	}
}
