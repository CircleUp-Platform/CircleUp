package com.circleup.location.controller;

import com.circleup.location.dto.GroupLiveLocationsResponse;
import com.circleup.location.dto.LiveMemberLocationResponse;
import com.circleup.location.dto.LocationShareSessionResponse;
import com.circleup.location.dto.StartShareSessionRequest;
import com.circleup.location.dto.UpdateCoordinateRequest;
import com.circleup.location.service.LocationSharingService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Objects;
import java.util.UUID;

/**
 * REST endpoints for user-controlled, group-scoped location sharing sessions and live coordinates.
 */
@RestController
@RequestMapping("/api/location/groups/{groupId}")
public class LocationController {

	private final LocationSharingService locationSharingService;

	public LocationController(LocationSharingService locationSharingService) {
		this.locationSharingService = Objects.requireNonNull(
				locationSharingService, "locationSharingService must not be null"
		);
	}

	@PostMapping("/sessions/start")
	public ResponseEntity<LocationShareSessionResponse> startOrRenewSession(
			@PathVariable UUID groupId,
			@RequestBody(required = false) StartShareSessionRequest request,
			Authentication authentication
	) {
		UUID authenticatedUserId = extractAuthenticatedUserId(authentication);
		Integer durationMinutes = request != null ? request.durationMinutes() : null;
		return ResponseEntity.ok(
				locationSharingService.startOrRenewSession(groupId, authenticatedUserId, durationMinutes)
		);
	}

	@PostMapping("/sessions/stop")
	public ResponseEntity<LocationShareSessionResponse> stopSession(
			@PathVariable UUID groupId,
			Authentication authentication
	) {
		UUID authenticatedUserId = extractAuthenticatedUserId(authentication);
		return ResponseEntity.ok(locationSharingService.stopSession(groupId, authenticatedUserId));
	}

	@GetMapping("/sessions/me")
	public ResponseEntity<LocationShareSessionResponse> getMyActiveSession(
			@PathVariable UUID groupId,
			Authentication authentication
	) {
		UUID authenticatedUserId = extractAuthenticatedUserId(authentication);
		return ResponseEntity.ok(locationSharingService.getMyActiveSession(groupId, authenticatedUserId));
	}

	@PutMapping("/coordinates")
	public ResponseEntity<LiveMemberLocationResponse> updateCoordinate(
			@PathVariable UUID groupId,
			@Valid @RequestBody UpdateCoordinateRequest request,
			Authentication authentication
	) {
		UUID authenticatedUserId = extractAuthenticatedUserId(authentication);
		return ResponseEntity.ok(locationSharingService.updateCoordinate(groupId, authenticatedUserId, request));
	}

	@GetMapping("/live")
	public ResponseEntity<GroupLiveLocationsResponse> getGroupLiveLocations(
			@PathVariable UUID groupId,
			Authentication authentication
	) {
		UUID authenticatedUserId = extractAuthenticatedUserId(authentication);
		return ResponseEntity.ok(locationSharingService.getGroupLiveLocations(groupId, authenticatedUserId));
	}

	private UUID extractAuthenticatedUserId(Authentication authentication) {
		if (authentication == null || authentication.getName() == null || authentication.getName().isBlank()) {
			throw new InsufficientAuthenticationException("Authenticated user identity is missing.");
		}
		try {
			return UUID.fromString(authentication.getName());
		} catch (IllegalArgumentException ex) {
			throw new InsufficientAuthenticationException("Authenticated user subject must be a valid UUID.");
		}
	}
}
