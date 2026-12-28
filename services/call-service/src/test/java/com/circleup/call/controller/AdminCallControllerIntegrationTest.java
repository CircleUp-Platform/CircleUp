package com.circleup.call.controller;

import com.circleup.call.client.GroupMembershipClient;
import com.circleup.call.entity.CallParticipant;
import com.circleup.call.entity.CallSession;
import com.circleup.call.entity.CallType;
import com.circleup.call.livekit.LiveKitClient;
import com.circleup.call.repository.CallParticipantRepository;
import com.circleup.call.repository.CallSessionRepository;
import com.circleup.call.security.AccessTokenVersionStore;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AdminCallControllerIntegrationTest {

	private static final String TEST_SECRET = "test-only-call-service-jwt-signing-secret-32-bytes";
	private static final String TEST_ISSUER = "circleup-auth-service-test";

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private CallSessionRepository callSessionRepository;

	@Autowired
	private CallParticipantRepository callParticipantRepository;

	@MockitoBean
	private AccessTokenVersionStore tokenVersionStore;

	@MockitoBean
	private GroupMembershipClient groupMembershipClient;

	@MockitoBean
	private LiveKitClient liveKitClient;

	@BeforeEach
	void setUp() {
		when(tokenVersionStore.validateTokenVersion(any(UUID.class), anyLong()))
				.thenReturn(AccessTokenVersionStore.ValidationStatus.VALID);
		callParticipantRepository.deleteAll();
		callSessionRepository.deleteAll();
	}

	private String signJwt(UUID userId, List<String> roles) {
		SecretKey key = Keys.hmacShaKeyFor(TEST_SECRET.getBytes(StandardCharsets.UTF_8));
		Instant now = Instant.now();
		return Jwts.builder()
				.id(UUID.randomUUID().toString())
				.issuer(TEST_ISSUER)
				.subject(userId.toString())
				.claim("tokenType", "ACCESS")
				.claim("roles", roles)
				.claim("ver", 1L)
				.issuedAt(Date.from(now))
				.expiration(Date.from(now.plusSeconds(900)))
				.signWith(key, Jwts.SIG.HS256)
				.compact();
	}

	private CallSession saveCall(UUID groupId, UUID creatorId, CallType type, Instant startedAt, boolean ended) {
		CallSession session = new CallSession(
				UUID.randomUUID(),
				groupId,
				creatorId,
				"room-" + UUID.randomUUID(),
				type,
				startedAt
		);
		if (ended) {
			session.end(creatorId, startedAt.plusSeconds(300));
		}
		return callSessionRepository.saveAndFlush(session);
	}

	private void addParticipant(UUID callId, UUID userId, Instant joinedAt, boolean left) {
		CallParticipant p = new CallParticipant(UUID.randomUUID(), callId, userId, joinedAt);
		if (left) {
			p.leave(joinedAt.plusSeconds(120));
		}
		callParticipantRepository.saveAndFlush(p);
	}

	@Test
	void unauthenticatedReturns401AndRoleUserReturns403() throws Exception {
		String memberToken = signJwt(UUID.randomUUID(), List.of("ROLE_USER"));

		mockMvc.perform(get("/api/calls/admin"))
				.andExpect(status().isUnauthorized());
		mockMvc.perform(get("/api/calls/admin/summary"))
				.andExpect(status().isUnauthorized());
		mockMvc.perform(get("/api/calls/admin/" + UUID.randomUUID()))
				.andExpect(status().isUnauthorized());

		mockMvc.perform(get("/api/calls/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
				.andExpect(status().isForbidden());
		mockMvc.perform(get("/api/calls/admin/summary")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
				.andExpect(status().isForbidden());
		mockMvc.perform(get("/api/calls/admin/" + UUID.randomUUID())
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
				.andExpect(status().isForbidden());
	}

	@Test
	void adminCanListFilterPaginateInspectAndSummarizeCallsWithoutLeakage() throws Exception {
		String adminToken = signJwt(UUID.randomUUID(), List.of("ROLE_ADMIN"));

		UUID groupA = UUID.randomUUID();
		UUID groupB = UUID.randomUUID();
		UUID creator = UUID.randomUUID();
		Instant t1 = Instant.parse("2026-12-20T10:00:00Z");
		Instant t2 = Instant.parse("2026-12-21T10:00:00Z");
		Instant t3 = Instant.parse("2026-12-22T10:00:00Z");

		CallSession activeVideoA = saveCall(groupA, creator, CallType.VIDEO, t1, false);
		CallSession endedAudioA = saveCall(groupA, creator, CallType.AUDIO, t2, true);
		saveCall(groupB, creator, CallType.VIDEO, t3, true);

		addParticipant(activeVideoA.getId(), UUID.randomUUID(), t1, false);
		addParticipant(activeVideoA.getId(), UUID.randomUUID(), t1.plusSeconds(10), false);
		addParticipant(activeVideoA.getId(), UUID.randomUUID(), t1.plusSeconds(20), true);

		// Paginated list across groups + no roomName / LiveKit secrets / participant rows
		mockMvc.perform(get("/api/calls/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("page", "0")
						.param("size", "2")
						.param("sort", "desc"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.items", hasSize(2)))
				.andExpect(jsonPath("$.totalElements").value(3))
				.andExpect(jsonPath("$.hasNext").value(true))
				.andExpect(jsonPath("$.hasPrevious").value(false))
				.andExpect(jsonPath("$.items[0].roomName").doesNotExist())
				.andExpect(jsonPath("$.items[0].participants").doesNotExist())
				.andExpect(jsonPath("$.items[0].livekitToken").doesNotExist());

		// Filters: groupId, callType, status, date range
		mockMvc.perform(get("/api/calls/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("groupId", groupA.toString())
						.param("callType", "AUDIO")
						.param("status", "ENDED")
						.param("from", "2026-12-21T00:00:00Z")
						.param("to", "2026-12-21T23:59:59Z"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.items", hasSize(1)))
				.andExpect(jsonPath("$.items[0].id").value(endedAudioA.getId().toString()));

		// Detail with aggregate participantSummary (no individual participants or roomName)
		mockMvc.perform(get("/api/calls/admin/" + activeVideoA.getId())
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(activeVideoA.getId().toString()))
				.andExpect(jsonPath("$.participantSummary.joinedCount").value(2))
				.andExpect(jsonPath("$.participantSummary.leftCount").value(1))
				.andExpect(jsonPath("$.participantSummary.totalCount").value(3))
				.andExpect(jsonPath("$.roomName").doesNotExist())
				.andExpect(jsonPath("$.participants").doesNotExist());

		// Missing call -> 404
		mockMvc.perform(get("/api/calls/admin/" + UUID.randomUUID())
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
				.andExpect(status().isNotFound());

		// Invalid UUID, callType, status, and date range -> 400
		mockMvc.perform(get("/api/calls/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("groupId", "not-a-uuid"))
				.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/calls/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("callType", "SCREEN"))
				.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/calls/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("status", "RINGING"))
				.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/calls/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("from", "2026-12-25T00:00:00Z")
						.param("to", "2026-12-20T00:00:00Z"))
				.andExpect(status().isBadRequest());

		// Summary counts
		mockMvc.perform(get("/api/calls/admin/summary")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.totalCalls").value(3))
				.andExpect(jsonPath("$.activeCalls").value(1))
				.andExpect(jsonPath("$.endedCalls").value(2))
				.andExpect(jsonPath("$.audioCalls").value(1))
				.andExpect(jsonPath("$.videoCalls").value(2));

		// Confirm zero calls to GroupMembershipClient and LiveKitClient
		verifyNoInteractions(groupMembershipClient);
		verifyNoInteractions(liveKitClient);
	}
}
