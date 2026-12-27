package com.circleup.auth.controller;

import com.circleup.auth.dto.AdminAuditLogPageResponse;
import com.circleup.auth.dto.ApiErrorResponse;
import com.circleup.auth.service.AdminAuditLogService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Read-only administrative security audit log endpoint protected by ROLE_ADMIN authorization.
 */
@RestController
@RequestMapping("/api/admin/audit-logs")
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Admin Audit Logs", description = "ROLE_ADMIN read-only access to security audit logs")
@SecurityRequirement(name = "bearerAuth")
public class AdminAuditLogController {

	private final AdminAuditLogService adminAuditLogService;

	public AdminAuditLogController(AdminAuditLogService adminAuditLogService) {
		this.adminAuditLogService = adminAuditLogService;
	}

	@GetMapping
	@Operation(
			summary = "List security audit logs",
			description = "Paginated read-only audit log query with optional event type, actor UUID, outcome, and date range filters."
	)
	@ApiResponses({
			@ApiResponse(responseCode = "200", description = "Audit logs retrieved"),
			@ApiResponse(responseCode = "400", description = "Invalid query parameter", content = @Content(schema = @Schema(implementation = ApiErrorResponse.class))),
			@ApiResponse(responseCode = "401", description = "Authentication required", content = @Content(schema = @Schema(implementation = ApiErrorResponse.class))),
			@ApiResponse(responseCode = "403", description = "Admin role required", content = @Content(schema = @Schema(implementation = ApiErrorResponse.class)))
	})
	public ResponseEntity<AdminAuditLogPageResponse> listAuditLogs(
			@RequestParam(required = false) String eventType,
			@RequestParam(required = false) String actorId,
			@RequestParam(required = false) String outcome,
			@RequestParam(required = false) String from,
			@RequestParam(required = false) String to,
			@RequestParam(defaultValue = "0") int page,
			@RequestParam(defaultValue = "20") int size,
			@RequestParam(defaultValue = "desc") String sort
	) {
		AdminAuditLogPageResponse response = adminAuditLogService.listAuditLogs(
				eventType,
				actorId,
				outcome,
				from,
				to,
				page,
				size,
				sort
		);
		return ResponseEntity.ok(response);
	}
}
