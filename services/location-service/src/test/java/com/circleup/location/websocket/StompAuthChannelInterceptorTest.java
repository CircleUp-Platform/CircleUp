package com.circleup.location.websocket;

import com.circleup.location.client.GroupMembershipClient;
import com.circleup.location.client.GroupMembershipUnavailableException;
import com.circleup.location.config.JwtProperties;
import com.circleup.location.security.AccessTokenVersionStore;
import com.circleup.location.security.JwtValidationService;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Date;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class StompAuthChannelInterceptorTest {

	private static final String SECRET = createSecret();
	private static final String ISSUER = "circleup-auth-service";
	private static final Instant FIXED_NOW = Instant.parse("2026-12-26T09:00:00Z");

	private AccessTokenVersionStore tokenVersionStore;
	private GroupMembershipClient groupMembershipClient;
	private MessageChannel channel;
	private StompAuthChannelInterceptor interceptor;
	private UUID userId;
	private UUID groupId;

	@BeforeEach
	void setUp() {
		JwtProperties jwtProperties = new JwtProperties();
		jwtProperties.setSecret(SECRET);
		jwtProperties.setIssuer(ISSUER);
		JwtValidationService jwtValidationService = new JwtValidationService(
				jwtProperties, Clock.fixed(FIXED_NOW, ZoneOffset.UTC)
		);
		tokenVersionStore = mock(AccessTokenVersionStore.class);
		groupMembershipClient = mock(GroupMembershipClient.class);
		channel = mock(MessageChannel.class);
		interceptor = new StompAuthChannelInterceptor(jwtValidationService, tokenVersionStore, groupMembershipClient);
		userId = UUID.randomUUID();
		groupId = UUID.randomUUID();
	}

	@Test
	void connectWithValidJwtAndActiveVersionSetsPrincipalAndStoresAuthHeader() {
		when(tokenVersionStore.validateTokenVersion(userId, 2L))
				.thenReturn(AccessTokenVersionStore.ValidationStatus.VALID);

		String bearer = "Bearer " + createToken(userId, ISSUER, 2L, FIXED_NOW.plusSeconds(300), SECRET);
		Map<String, Object> sessionAttrs = new HashMap<>();
		Message<byte[]> connectMessage = connectMessage(bearer, sessionAttrs);
		Message<?> result = interceptor.preSend(connectMessage, channel);

		StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(result, StompHeaderAccessor.class);
		assertNotNull(accessor);
		assertNotNull(accessor.getUser());
		assertEquals(userId.toString(), accessor.getUser().getName());
		assertTrue(accessor.getUser() instanceof UsernamePasswordAuthenticationToken);
		assertEquals(bearer, sessionAttrs.get(StompAuthChannelInterceptor.SESSION_AUTH_HEADER_KEY));
		verify(tokenVersionStore).validateTokenVersion(userId, 2L);
	}

	@Test
	void connectRejectsMissingOrNonBearerAuthorizationHeader() {
		Message<byte[]> noHeader = connectMessage(null, new HashMap<>());
		assertThrows(MessagingException.class, () -> interceptor.preSend(noHeader, channel));

		Message<byte[]> basicAuth = connectMessage("Basic abc123", new HashMap<>());
		assertThrows(MessagingException.class, () -> interceptor.preSend(basicAuth, channel));

		Message<byte[]> blankBearer = connectMessage("Bearer   ", new HashMap<>());
		assertThrows(MessagingException.class, () -> interceptor.preSend(blankBearer, channel));

		verifyNoInteractions(tokenVersionStore, groupMembershipClient);
	}

	@Test
	void connectRejectsExpiredOrInvalidJwt() {
		Message<byte[]> expired = connectMessage("Bearer " + createToken(userId, ISSUER, 0L, FIXED_NOW.minusSeconds(10), SECRET), new HashMap<>());
		assertThrows(MessagingException.class, () -> interceptor.preSend(expired, channel));

		Message<byte[]> wrongSecret = connectMessage("Bearer " + createToken(
				userId, ISSUER, 0L, FIXED_NOW.plusSeconds(300), createSecret()
		), new HashMap<>());
		assertThrows(MessagingException.class, () -> interceptor.preSend(wrongSecret, channel));

		Message<byte[]> wrongIssuer = connectMessage("Bearer " + createToken(userId, "other-issuer", 0L, FIXED_NOW.plusSeconds(300), SECRET), new HashMap<>());
		assertThrows(MessagingException.class, () -> interceptor.preSend(wrongIssuer, channel));

		verifyNoInteractions(tokenVersionStore, groupMembershipClient);
	}

	@Test
	void connectRejectsRevokedTokenVersion() {
		when(tokenVersionStore.validateTokenVersion(userId, 1L))
				.thenReturn(AccessTokenVersionStore.ValidationStatus.REVOKED);

		Message<byte[]> message = connectMessage("Bearer " + createToken(userId, ISSUER, 1L, FIXED_NOW.plusSeconds(300), SECRET), new HashMap<>());
		assertThrows(MessagingException.class, () -> interceptor.preSend(message, channel));
	}

	@Test
	void connectFailsClosedWhenRedisTokenVersionStoreUnavailable() {
		when(tokenVersionStore.validateTokenVersion(userId, 0L))
				.thenReturn(AccessTokenVersionStore.ValidationStatus.UNAVAILABLE);

		Message<byte[]> message = connectMessage("Bearer " + createToken(userId, ISSUER, 0L, FIXED_NOW.plusSeconds(300), SECRET), new HashMap<>());
		assertThrows(MessagingException.class, () -> interceptor.preSend(message, channel));
	}

	@Test
	void subscribeAllowsAuthorizedGroupMemberAndForwardsSessionBearerToken() {
		String bearer = "Bearer session-jwt-value";
		when(groupMembershipClient.isGroupMember(groupId, userId, bearer)).thenReturn(true);

		Map<String, Object> sessionAttrs = new HashMap<>();
		sessionAttrs.put(StompAuthChannelInterceptor.SESSION_AUTH_HEADER_KEY, bearer);
		Message<byte[]> subscribe = subscribeMessage(userId, "/topic/groups." + groupId + ".location", sessionAttrs);
		Message<?> result = interceptor.preSend(subscribe, channel);

		assertNotNull(result);
		verify(groupMembershipClient).isGroupMember(groupId, userId, bearer);
	}

	@Test
	void subscribeRejectsUnauthenticatedClientWithoutCallingGroupService() {
		StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
		accessor.setDestination("/topic/groups." + groupId + ".location");
		accessor.setSessionAttributes(new HashMap<>());
		Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

		assertThrows(MessagingException.class, () -> interceptor.preSend(message, channel));
		verifyNoInteractions(groupMembershipClient);
	}

	@Test
	void subscribeRejectsMissingSessionAuthorizationHeaderWithoutCallingGroupService() {
		Message<byte[]> subscribe = subscribeMessage(userId, "/topic/groups." + groupId + ".location", new HashMap<>());
		assertThrows(MessagingException.class, () -> interceptor.preSend(subscribe, channel));
		verifyNoInteractions(groupMembershipClient);
	}

	@Test
	void subscribeRejectsNonMember() {
		String bearer = "Bearer session-jwt-value";
		when(groupMembershipClient.isGroupMember(groupId, userId, bearer)).thenReturn(false);

		Map<String, Object> sessionAttrs = new HashMap<>();
		sessionAttrs.put(StompAuthChannelInterceptor.SESSION_AUTH_HEADER_KEY, bearer);
		Message<byte[]> subscribe = subscribeMessage(userId, "/topic/groups." + groupId + ".location", sessionAttrs);
		assertThrows(MessagingException.class, () -> interceptor.preSend(subscribe, channel));
	}

	@Test
	void subscribeFailsClosedWhenGroupServiceRejectsAuthOrIsUnavailable() {
		String bearer = "Bearer session-jwt-value";
		Map<String, Object> sessionAttrs = new HashMap<>();
		sessionAttrs.put(StompAuthChannelInterceptor.SESSION_AUTH_HEADER_KEY, bearer);

		when(groupMembershipClient.isGroupMember(groupId, userId, bearer))
				.thenThrow(new GroupMembershipUnavailableException("Group Service down"));
		Message<byte[]> subscribe = subscribeMessage(userId, "/topic/groups." + groupId + ".location", sessionAttrs);
		assertThrows(MessagingException.class, () -> interceptor.preSend(subscribe, channel));

		org.mockito.Mockito.reset(groupMembershipClient);
		when(groupMembershipClient.isGroupMember(groupId, userId, bearer))
				.thenThrow(new InsufficientAuthenticationException("401 from Group Service"));
		assertThrows(MessagingException.class, () -> interceptor.preSend(subscribe, channel));
	}

	@Test
	void subscribeRejectsInvalidAndDisallowedDestinations() {
		Map<String, Object> sessionAttrs = new HashMap<>();
		sessionAttrs.put(StompAuthChannelInterceptor.SESSION_AUTH_HEADER_KEY, "Bearer session-jwt-value");
		List<String> invalidDestinations = List.of(
				"",
				"/topic/groups.*.location",
				"/topic/groups.not-a-uuid.location",
				"/topic/groups." + groupId,
				"/topic/groups." + groupId + ".location.extra",
				"/topic/admin",
				"/user/queue/location"
		);

		for (String destination : invalidDestinations) {
			Message<byte[]> message = subscribeMessage(userId, destination, sessionAttrs);
			assertThrows(MessagingException.class, () -> interceptor.preSend(message, channel),
					"Expected rejection for destination: " + destination);
		}
		verifyNoInteractions(groupMembershipClient);
	}

	@Test
	void sendRejectsClientBroadcastToGroupTopicAndProtectedBrokerDestinations() {
		List<String> disallowedSendDestinations = List.of(
				"",
				"   ",
				"/topic",
				"/topic/groups." + groupId + ".location",
				"/topic/groups." + groupId + ".other",
				"/topic/admin",
				"/queue",
				"/queue/location",
				"/user",
				"/user/queue/location"
		);

		for (String destination : disallowedSendDestinations) {
			Message<byte[]> send = sendMessage(userId, destination);
			assertThrows(MessagingException.class, () -> interceptor.preSend(send, channel),
					"Expected SEND rejection for destination: " + destination);
		}
		verifyNoInteractions(groupMembershipClient, tokenVersionStore);
	}

	@Test
	void disconnectClearsStoredAuthorizationHeaderFromSessionAttributes() {
		Map<String, Object> sessionAttrs = new HashMap<>();
		sessionAttrs.put(StompAuthChannelInterceptor.SESSION_AUTH_HEADER_KEY, "Bearer secret-jwt");

		StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.DISCONNECT);
		accessor.setSessionAttributes(sessionAttrs);
		Message<byte[]> disconnect = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

		interceptor.preSend(disconnect, channel);
		assertFalse(sessionAttrs.containsKey(StompAuthChannelInterceptor.SESSION_AUTH_HEADER_KEY));
	}

	private Message<byte[]> connectMessage(String authHeader, Map<String, Object> sessionAttrs) {
		StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
		if (authHeader != null) {
			accessor.setNativeHeader(HttpHeaders.AUTHORIZATION, authHeader);
		}
		accessor.setSessionAttributes(sessionAttrs);
		accessor.setLeaveMutable(true);
		return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
	}

	private Message<byte[]> sendMessage(UUID authenticatedUser, String destination) {
		StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
		accessor.setUser(new UsernamePasswordAuthenticationToken(authenticatedUser.toString(), null, List.of()));
		accessor.setDestination(destination);
		return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
	}

	private Message<byte[]> subscribeMessage(UUID authenticatedUser, String destination, Map<String, Object> sessionAttrs) {
		StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
		accessor.setUser(new UsernamePasswordAuthenticationToken(authenticatedUser.toString(), null, List.of()));
		accessor.setDestination(destination);
		accessor.setSessionAttributes(sessionAttrs);
		return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
	}

	private String createToken(UUID subject, String issuer, long version, Instant expiresAt, String secret) {
		SecretKey key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
		return Jwts.builder()
				.id(UUID.randomUUID().toString())
				.issuer(issuer)
				.subject(subject.toString())
				.claim("tokenType", "ACCESS")
				.claim("roles", List.of("ROLE_USER"))
				.claim("ver", version)
				.issuedAt(Date.from(FIXED_NOW))
				.expiration(Date.from(expiresAt))
				.signWith(key, Jwts.SIG.HS256)
				.compact();
	}

	private static String createSecret() {
		byte[] secret = new byte[32];
		new SecureRandom().nextBytes(secret);
		return HexFormat.of().formatHex(secret);
	}
}
