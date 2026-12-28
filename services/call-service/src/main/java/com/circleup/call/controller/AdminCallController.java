package com.circleup.call.controller;

import com.circleup.call.dto.AdminCallDetailResponse;
import com.circleup.call.dto.AdminCallPageResponse;
import com.circleup.call.dto.AdminCallSummaryResponse;
import com.circleup.call.service.AdminCallService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/**
 * Read-only platform-wide call oversight endpoints restricted to ROLE_ADMIN.
 * Caller role is derived strictly from the validated JWT authentication context.
 */
@RestController
@RequestMapping("/api/calls/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminCallController {

	private static final String ROLE_ADMIN = "ROLE_ADMIN";

	private final AdminCallService adminCallService;

	public AdminCallController(AdminCallService adminCallService) {
		this.adminCallService = adminCallService;
	}

	@GetMapping
	public ResponseEntity<AdminCallPageResponse> listCalls(
			@RequestParam(required = false) String groupId,
			@RequestParam(required = false) String callType,
			@RequestParam(required = false) String status,
			@RequestParam(required = false) String from,
			@RequestParam(required = false) String to,
			@RequestParam(defaultValue = "0") int page,
			@RequestParam(defaultValue = "20") int size,
			@RequestParam(defaultValue = "desc") String sort,
			Authentication authentication
	) {
		return ResponseEntity.ok(adminCallService.listCalls(
				isAdmin(authentication),
				groupId,
				callType,
				status,
				from,
				to,
				page,
				size,
				sort
		));
	}

	@GetMapping("/summary")
	public ResponseEntity<AdminCallSummaryResponse> getCallSummary(Authentication authentication) {
		return ResponseEntity.ok(adminCallService.getCallSummary(isAdmin(authentication)));
	}

	@GetMapping("/{callId}")
	public ResponseEntity<AdminCallDetailResponse> getCallById(
			@PathVariable UUID callId,
			Authentication authentication
	) {
		return ResponseEntity.ok(adminCallService.getCallById(isAdmin(authentication), callId));
	}

	private static boolean isAdmin(Authentication authentication) {
		return authentication != null && authentication.getAuthorities().stream()
				.anyMatch(authority -> ROLE_ADMIN.equals(authority.getAuthority()));
	}
}
