package com.circleup.auth.controller;

import com.circleup.auth.dto.GuardianConsentDtos.GuardianTokenInspectResponse;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianTokenRespondRequest;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianTokenRespondResponse;
import com.circleup.auth.dto.GuardianConsentDtos.ResendGuardianConsentRequest;
import com.circleup.auth.dto.MessageResponse;
import com.circleup.auth.service.GuardianConsentService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public, token-protected endpoints for guardian email confirmation and enumeration-safe resend.
 * Email confirmation proves inbox access only and does NOT activate the minor account.
 */
@RestController
@RequestMapping("/api/auth/guardian-consent")
public class GuardianConsentPublicController {

	private final GuardianConsentService consentService;

	public GuardianConsentPublicController(GuardianConsentService consentService) {
		this.consentService = consentService;
	}

	@GetMapping("/confirm")
	public ResponseEntity<GuardianTokenInspectResponse> inspectToken(@RequestParam String token) {
		return ResponseEntity.ok(consentService.inspectConfirmationToken(token));
	}

	@PostMapping("/confirm")
	public ResponseEntity<GuardianTokenRespondResponse> respondToToken(
			@Valid @RequestBody GuardianTokenRespondRequest request
	) {
		return ResponseEntity.ok(consentService.respondToConfirmationToken(request.token(), request.decision()));
	}

	@PostMapping("/resend")
	public ResponseEntity<MessageResponse> resend(@Valid @RequestBody ResendGuardianConsentRequest request) {
		consentService.resendConfirmationEmail(request.minorEmail(), request.guardianEmail());
		return ResponseEntity.accepted().body(new MessageResponse(
				"If a pending minor registration matches those emails, a confirmation link will be sent subject to cooldown limits."
		));
	}
}
