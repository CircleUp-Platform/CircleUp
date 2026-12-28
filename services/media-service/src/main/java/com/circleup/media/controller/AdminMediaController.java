package com.circleup.media.controller;

import com.circleup.media.dto.AdminMediaItemResponse;
import com.circleup.media.dto.AdminMediaPageResponse;
import com.circleup.media.dto.AdminMediaSummaryResponse;
import com.circleup.media.service.AdminMediaService;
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
 * Read-only platform-wide media metadata oversight endpoints restricted to ROLE_ADMIN.
 * Caller role is derived strictly from the validated JWT authentication context.
 */
@RestController
@RequestMapping("/api/media/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminMediaController {

	private static final String ROLE_ADMIN = "ROLE_ADMIN";

	private final AdminMediaService adminMediaService;

	public AdminMediaController(AdminMediaService adminMediaService) {
		this.adminMediaService = adminMediaService;
	}

	@GetMapping
	public ResponseEntity<AdminMediaPageResponse> listMedia(
			@RequestParam(required = false) String groupId,
			@RequestParam(required = false) String uploadedBy,
			@RequestParam(required = false) String mediaType,
			@RequestParam(required = false) String uploadStatus,
			@RequestParam(required = false) String search,
			@RequestParam(required = false) String from,
			@RequestParam(required = false) String to,
			@RequestParam(defaultValue = "0") int page,
			@RequestParam(defaultValue = "20") int size,
			@RequestParam(defaultValue = "desc") String sort,
			Authentication authentication
	) {
		return ResponseEntity.ok(adminMediaService.listMedia(
				isAdmin(authentication),
				groupId,
				uploadedBy,
				mediaType,
				uploadStatus,
				search,
				from,
				to,
				page,
				size,
				sort
		));
	}

	@GetMapping("/summary")
	public ResponseEntity<AdminMediaSummaryResponse> getMediaSummary(Authentication authentication) {
		return ResponseEntity.ok(adminMediaService.getMediaSummary(isAdmin(authentication)));
	}

	@GetMapping("/{mediaId}")
	public ResponseEntity<AdminMediaItemResponse> getMediaById(
			@PathVariable UUID mediaId,
			Authentication authentication
	) {
		return ResponseEntity.ok(adminMediaService.getMediaById(isAdmin(authentication), mediaId));
	}

	private static boolean isAdmin(Authentication authentication) {
		return authentication != null && authentication.getAuthorities().stream()
				.anyMatch(authority -> ROLE_ADMIN.equals(authority.getAuthority()));
	}
}
