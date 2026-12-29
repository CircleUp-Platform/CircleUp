package com.circleup.location.websocket;

import com.circleup.location.client.GroupMembershipClient;
import com.circleup.location.client.GroupMembershipUnavailableException;
import com.circleup.location.config.LocationProperties;
import com.circleup.location.security.AccessTokenVersionStore;
import com.circleup.location.security.JwtValidationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class StompSessionRevalidatorTest {

	private static final Instant T0 = Instant.parse("2026-12-28T10:00:00Z");

	private StompSessionRegistry registry;
	private JwtValidationService jwtValidationService;
	private AccessTokenVersionStore tokenVersionStore;
	private GroupMembershipClient groupMembershipClient;
	private LocationProperties properties;
	private WebSocketSession wsSession;

	private UUID userId;
	private UUID groupId;
	private Jwt validJwt;

	@BeforeEach
	void setUp() {
		registry = new StompSessionRegistry();
		jwtValidationService = mock(JwtValidationService.class);
		tokenVersionStore = mock(AccessTokenVersionStore.class);
		groupMembershipClient = mock(GroupMembershipClient.class);
		properties = new LocationProperties();
		properties.getWebsocket().setRevalidationEnabled(true);
		properties.getWebsocket().setJwtRevalidationInterval(Duration.ofSeconds(15));
		properties.getWebsocket().setMembershipRevalidationInterval(Duration.ofSeconds(30));

		wsSession = mock(WebSocketSession.class);
		when(wsSession.getId()).thenReturn("sess-1");
		when(wsSession.isOpen()).thenReturn(true);

		userId = UUID.randomUUID();
		groupId = UUID.randomUUID();
		validJwt = Jwt.withTokenValue("tok-valid")
				.header("alg", "HS256")
				.subject(userId.toString())
				.claim("ver", 1L)
				.issuedAt(T0)
				.expiresAt(T0.plusSeconds(900))
				.build();

		registry.registerWebSocketSession(wsSession);
		registry.registerConnect("sess-1", userId, "tok-valid", T0);
		registry.registerSubscribe("sess-1", "sub-1", groupId, T0);
	}

	private StompSessionRevalidator revalidatorAt(Instant now) {
		return new StompSessionRevalidator(
				registry,
				jwtValidationService,
				tokenVersionStore,
				groupMembershipClient,
				properties,
				Clock.fixed(now, ZoneOffset.UTC)
		);
	}

	@Test
	void validJwtAndActiveMemberRemainAuthorized() {
		when(jwtValidationService.parseAndValidateToken("tok-valid")).thenReturn(validJwt);
		when(jwtValidationService.extractUserId(validJwt)).thenReturn(userId);
		when(tokenVersionStore.validateTokenVersion(userId, 1L)).thenReturn(AccessTokenVersionStore.ValidationStatus.VALID);
		when(groupMembershipClient.isGroupMember(groupId, userId, "Bearer tok-valid")).thenReturn(true);

		int revoked = revalidatorAt(T0.plusSeconds(31)).revalidateActiveSessions();
		assertThat(revoked).isZero();
		assertThat(registry.isAuthorizedForGroup("sess-1", groupId)).isTrue();
	}

	@Test
	void expiredJwtRevokesSessionAndClosesWebSocket() throws Exception {
		when(jwtValidationService.parseAndValidateToken("tok-valid"))
				.thenThrow(new JwtValidationService.ExpiredTokenException());

		int revoked = revalidatorAt(T0.plusSeconds(16)).revalidateActiveSessions();
		assertThat(revoked).isEqualTo(1);
		assertThat(registry.isAuthorizedForGroup("sess-1", groupId)).isFalse();
		assertThat(registry.activeSessionCount()).isZero();
		verify(wsSession).close(any(CloseStatus.class));
	}

	@Test
	void revokedTokenVersionFailsClosed() {
		when(jwtValidationService.parseAndValidateToken("tok-valid")).thenReturn(validJwt);
		when(jwtValidationService.extractUserId(validJwt)).thenReturn(userId);
		when(tokenVersionStore.validateTokenVersion(userId, 1L)).thenReturn(AccessTokenVersionStore.ValidationStatus.REVOKED);

		int revoked = revalidatorAt(T0.plusSeconds(16)).revalidateActiveSessions();
		assertThat(revoked).isEqualTo(1);
		assertThat(registry.isAuthorizedForGroup("sess-1", groupId)).isFalse();
	}

	@Test
	void valkeyUnavailableFailsClosed() {
		when(jwtValidationService.parseAndValidateToken("tok-valid")).thenReturn(validJwt);
		when(jwtValidationService.extractUserId(validJwt)).thenReturn(userId);
		when(tokenVersionStore.validateTokenVersion(userId, 1L)).thenReturn(AccessTokenVersionStore.ValidationStatus.UNAVAILABLE);

		int revoked = revalidatorAt(T0.plusSeconds(16)).revalidateActiveSessions();
		assertThat(revoked).isEqualTo(1);
		assertThat(registry.isAuthorizedForGroup("sess-1", groupId)).isFalse();
	}

	@Test
	void removedMemberLosesOnlyRevokedGroupWhileKeepingOtherAuthorizedGroup() {
		UUID otherGroup = UUID.randomUUID();
		registry.registerSubscribe("sess-1", "sub-2", otherGroup, T0);

		when(jwtValidationService.parseAndValidateToken("tok-valid")).thenReturn(validJwt);
		when(jwtValidationService.extractUserId(validJwt)).thenReturn(userId);
		when(tokenVersionStore.validateTokenVersion(userId, 1L)).thenReturn(AccessTokenVersionStore.ValidationStatus.VALID);
		when(groupMembershipClient.isGroupMember(eq(groupId), eq(userId), eq("Bearer tok-valid"))).thenReturn(false);
		when(groupMembershipClient.isGroupMember(eq(otherGroup), eq(userId), eq("Bearer tok-valid"))).thenReturn(true);

		revalidatorAt(T0.plusSeconds(31)).revalidateActiveSessions();
		assertThat(registry.isAuthorizedForGroup("sess-1", groupId)).isFalse();
		assertThat(registry.isAuthorizedForGroup("sess-1", otherGroup)).isTrue();
	}

	@Test
	void groupServiceUnavailableFailsClosedAndClosesLastSubscription() {
		when(jwtValidationService.parseAndValidateToken("tok-valid")).thenReturn(validJwt);
		when(jwtValidationService.extractUserId(validJwt)).thenReturn(userId);
		when(tokenVersionStore.validateTokenVersion(userId, 1L)).thenReturn(AccessTokenVersionStore.ValidationStatus.VALID);
		when(groupMembershipClient.isGroupMember(eq(groupId), eq(userId), eq("Bearer tok-valid")))
				.thenThrow(new GroupMembershipUnavailableException("down"));

		int revoked = revalidatorAt(T0.plusSeconds(31)).revalidateActiveSessions();
		assertThat(revoked).isEqualTo(1);
		assertThat(registry.isAuthorizedForGroup("sess-1", groupId)).isFalse();
		assertThat(registry.activeSessionCount()).isZero();
	}

	@Test
	void revokeAndUnregisterAreIdempotent() {
		registry.revokeSession("sess-1", "TEST_1");
		registry.revokeSession("sess-1", "TEST_2");
		registry.unregisterSession("sess-1");
		assertThat(registry.activeSessionCount()).isZero();
	}
}
