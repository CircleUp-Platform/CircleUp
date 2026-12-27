package com.circleup.location.controller;

import com.circleup.location.client.GroupMembershipUnavailableException;
import com.circleup.location.config.JwtProperties;
import com.circleup.location.dto.GroupLiveLocationsResponse;
import com.circleup.location.dto.LiveMemberLocationResponse;
import com.circleup.location.dto.LocationShareSessionResponse;
import com.circleup.location.dto.UpdateCoordinateRequest;
import com.circleup.location.entity.ShareSessionStatus;
import com.circleup.location.exception.LocationAccessDeniedException;
import com.circleup.location.exception.LocationRateLimitException;
import com.circleup.location.exception.LocationSessionNotFoundException;
import com.circleup.location.exception.LocationValidationException;
import com.circleup.location.security.AccessTokenVersionStore;
import com.circleup.location.service.LocationSharingService;
import com.circleup.location.storage.LocationStoreUnavailableException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ActiveProfiles("test")
class LocationControllerTest {

	@Autowired
	private WebApplicationContext context;

	@Autowired
	private JwtProperties jwtProperties;

	@MockitoBean
	private LocationSharingService locationSharingService;

	@MockitoBean
	private AccessTokenVersionStore tokenVersionStore;

	private MockMvc mockMvc;
	private UUID groupId;
	private UUID userId;
	private UUID sessionId;
	private Instant startedAt;
	private Instant expiresAt;

	@BeforeEach
	void setUp() {
		when(tokenVersionStore.validateTokenVersion(any(UUID.class), anyLong()))
				.thenReturn(AccessTokenVersionStore.ValidationStatus.VALID);
		mockMvc = MockMvcBuilders.webAppContextSetup(context)
				.apply(springSecurity())
				.build();
		groupId = UUID.randomUUID();
		userId = UUID.randomUUID();
		sessionId = UUID.randomUUID();
		startedAt = Instant.parse("2026-12-26T09:00:00Z");
		expiresAt = Instant.parse("2026-12-26T10:00:00Z");
	}

	@Test
	void startSessionReturnsOkAndPassesAuthenticatedUserId() throws Exception {
		LocationShareSessionResponse response = new LocationShareSessionResponse(
				sessionId, groupId, userId, ShareSessionStatus.ACTIVE, startedAt, expiresAt, null
		);
		when(locationSharingService.startOrRenewSession(groupId, userId, 60)).thenReturn(response);

		mockMvc.perform(post("/api/location/groups/{groupId}/sessions/start", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId))
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"durationMinutes\":60}"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.sessionId").value(sessionId.toString()))
				.andExpect(jsonPath("$.groupId").value(groupId.toString()))
				.andExpect(jsonPath("$.userId").value(userId.toString()))
				.andExpect(jsonPath("$.status").value("ACTIVE"));

		verify(locationSharingService).startOrRenewSession(groupId, userId, 60);
	}

	@Test
	void startSessionWithoutBodyUsesNullDuration() throws Exception {
		LocationShareSessionResponse response = new LocationShareSessionResponse(
				sessionId, groupId, userId, ShareSessionStatus.ACTIVE, startedAt, expiresAt, null
		);
		when(locationSharingService.startOrRenewSession(eq(groupId), eq(userId), isNull()))
				.thenReturn(response);

		mockMvc.perform(post("/api/location/groups/{groupId}/sessions/start", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.sessionId").value(sessionId.toString()));

		verify(locationSharingService).startOrRenewSession(groupId, userId, null);
	}

	@Test
	void stopSessionReturnsOkAndStoppedStatus() throws Exception {
		Instant stoppedAt = Instant.parse("2026-12-26T09:15:00Z");
		LocationShareSessionResponse response = new LocationShareSessionResponse(
				sessionId, groupId, userId, ShareSessionStatus.STOPPED, startedAt, expiresAt, stoppedAt
		);
		when(locationSharingService.stopSession(groupId, userId)).thenReturn(response);

		mockMvc.perform(post("/api/location/groups/{groupId}/sessions/stop", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.status").value("STOPPED"))
				.andExpect(jsonPath("$.stoppedAt").value(stoppedAt.toString()));

		verify(locationSharingService).stopSession(groupId, userId);
	}

	@Test
	void getMyActiveSessionReturnsOk() throws Exception {
		LocationShareSessionResponse response = new LocationShareSessionResponse(
				sessionId, groupId, userId, ShareSessionStatus.ACTIVE, startedAt, expiresAt, null
		);
		when(locationSharingService.getMyActiveSession(groupId, userId)).thenReturn(response);

		mockMvc.perform(get("/api/location/groups/{groupId}/sessions/me", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.sessionId").value(sessionId.toString()))
				.andExpect(jsonPath("$.userId").value(userId.toString()));

		verify(locationSharingService).getMyActiveSession(groupId, userId);
	}

	@Test
	void updateCoordinateReturnsOkAndPassesAuthenticatedUserId() throws Exception {
		Instant updatedAt = Instant.parse("2026-12-26T09:10:00Z");
		LiveMemberLocationResponse response = new LiveMemberLocationResponse(
				groupId, userId, 12.9716, 77.5946, 15.0, updatedAt, expiresAt
		);
		when(locationSharingService.updateCoordinate(
				eq(groupId), eq(userId), eq(new UpdateCoordinateRequest(12.9716, 77.5946, 15.0))
		)).thenReturn(response);

		mockMvc.perform(put("/api/location/groups/{groupId}/coordinates", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId))
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"latitude\":12.9716,\"longitude\":77.5946,\"accuracyMeters\":15.0}"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.groupId").value(groupId.toString()))
				.andExpect(jsonPath("$.userId").value(userId.toString()))
				.andExpect(jsonPath("$.latitude").value(12.9716))
				.andExpect(jsonPath("$.longitude").value(77.5946))
				.andExpect(jsonPath("$.accuracyMeters").value(15.0));

		verify(locationSharingService).updateCoordinate(
				groupId, userId, new UpdateCoordinateRequest(12.9716, 77.5946, 15.0)
		);
	}

	@Test
	void getGroupLiveLocationsReturnsOk() throws Exception {
		Instant updatedAt = Instant.parse("2026-12-26T09:10:00Z");
		LiveMemberLocationResponse member = new LiveMemberLocationResponse(
				groupId, userId, 12.9716, 77.5946, 10.0, updatedAt, expiresAt
		);
		when(locationSharingService.getGroupLiveLocations(groupId, userId))
				.thenReturn(new GroupLiveLocationsResponse(groupId, List.of(member)));

		mockMvc.perform(get("/api/location/groups/{groupId}/live", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId)))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.groupId").value(groupId.toString()))
				.andExpect(jsonPath("$.activeMembers", hasSize(1)))
				.andExpect(jsonPath("$.activeMembers[0].userId").value(userId.toString()));

		verify(locationSharingService).getGroupLiveLocations(groupId, userId);
	}

	@Test
	void unauthenticatedRequestsReturnUnauthorized() throws Exception {
		mockMvc.perform(post("/api/location/groups/{groupId}/sessions/start", groupId))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

		mockMvc.perform(post("/api/location/groups/{groupId}/sessions/stop", groupId))
				.andExpect(status().isUnauthorized());

		mockMvc.perform(get("/api/location/groups/{groupId}/sessions/me", groupId))
				.andExpect(status().isUnauthorized());

		mockMvc.perform(put("/api/location/groups/{groupId}/coordinates", groupId)
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"latitude\":12.9,\"longitude\":77.5,\"accuracyMeters\":5.0}"))
				.andExpect(status().isUnauthorized());

		mockMvc.perform(get("/api/location/groups/{groupId}/live", groupId))
				.andExpect(status().isUnauthorized());

		verifyNoInteractions(locationSharingService);
	}

	@Test
	void updateCoordinateRejectsMissingRequiredFields() throws Exception {
		mockMvc.perform(put("/api/location/groups/{groupId}/coordinates", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId))
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"latitude\":12.9716}"))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
				.andExpect(jsonPath("$.details", hasSize(2)));

		verifyNoInteractions(locationSharingService);
	}

	@Test
	void invalidGroupIdReturnsBadRequest() throws Exception {
		mockMvc.perform(get("/api/location/groups/{groupId}/live", "not-a-uuid")
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId)))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("INVALID_REQUEST"));

		verifyNoInteractions(locationSharingService);
	}

	@Test
	void mapsDomainAndInfrastructureExceptionsToExpectedStatuses() throws Exception {
		when(locationSharingService.getGroupLiveLocations(groupId, userId))
				.thenThrow(new LocationAccessDeniedException("Not a group member."));
		mockMvc.perform(get("/api/location/groups/{groupId}/live", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId)))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("FORBIDDEN"));

		when(locationSharingService.getMyActiveSession(groupId, userId))
				.thenThrow(new LocationSessionNotFoundException("No active session."));
		mockMvc.perform(get("/api/location/groups/{groupId}/sessions/me", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId)))
				.andExpect(status().isNotFound())
				.andExpect(jsonPath("$.code").value("LOCATION_SESSION_NOT_FOUND"));

		when(locationSharingService.startOrRenewSession(groupId, userId, 1))
				.thenThrow(new LocationValidationException("durationMinutes out of range."));
		mockMvc.perform(post("/api/location/groups/{groupId}/sessions/start", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId))
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"durationMinutes\":1}"))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));

		when(locationSharingService.updateCoordinate(eq(groupId), eq(userId), any(UpdateCoordinateRequest.class)))
				.thenThrow(new LocationRateLimitException("Too frequent."));
		mockMvc.perform(put("/api/location/groups/{groupId}/coordinates", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId))
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"latitude\":12.9,\"longitude\":77.5,\"accuracyMeters\":5.0}"))
				.andExpect(status().isTooManyRequests())
				.andExpect(jsonPath("$.code").value("LOCATION_UPDATE_RATE_LIMITED"));

		when(locationSharingService.stopSession(groupId, userId))
				.thenThrow(new GroupMembershipUnavailableException("Group Service unavailable."));
		mockMvc.perform(post("/api/location/groups/{groupId}/sessions/stop", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId)))
				.andExpect(status().isServiceUnavailable())
				.andExpect(jsonPath("$.code").value("GROUP_MEMBERSHIP_UNAVAILABLE"));

		org.mockito.Mockito.reset(locationSharingService);
		when(locationSharingService.getGroupLiveLocations(groupId, userId))
				.thenThrow(new LocationStoreUnavailableException("Redis unavailable.", new RuntimeException("down")));
		mockMvc.perform(get("/api/location/groups/{groupId}/live", groupId)
						.header(HttpHeaders.AUTHORIZATION, bearerToken(userId)))
				.andExpect(status().isServiceUnavailable())
				.andExpect(jsonPath("$.code").value("LOCATION_STORE_UNAVAILABLE"));
	}

	private String bearerToken(UUID subject) {
		SecretKey key = Keys.hmacShaKeyFor(jwtProperties.getSecret().getBytes(StandardCharsets.UTF_8));
		Instant now = Instant.now();
		String jwt = Jwts.builder()
				.id(UUID.randomUUID().toString())
				.issuer(jwtProperties.getIssuer())
				.subject(subject.toString())
				.claim("tokenType", "ACCESS")
				.claim("roles", List.of("ROLE_USER"))
				.claim("ver", 0L)
				.issuedAt(Date.from(now))
				.expiration(Date.from(now.plusSeconds(300)))
				.signWith(key, Jwts.SIG.HS256)
				.compact();
		return "Bearer " + jwt;
	}
}
