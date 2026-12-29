package com.circleup.chat.websocket;

import com.circleup.chat.client.FriendshipClient;
import com.circleup.chat.client.FriendshipVerificationUnavailableException;
import com.circleup.chat.client.GroupMembershipClient;
import com.circleup.chat.config.JwtProperties;
import com.circleup.chat.entity.Conversation;
import com.circleup.chat.repository.ConversationParticipantRepository;
import com.circleup.chat.repository.ConversationRepository;
import com.circleup.chat.security.AccessTokenVersionStore;
import com.circleup.chat.security.JwtValidationService;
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
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class StompAuthChannelInterceptorTest {

	private static final String SECRET = "test-secret-key-at-least-32-bytes-long-123456";
	private static final String ISSUER = "circleup-auth-service";
	private static final Instant NOW = Instant.parse("2026-12-28T16:00:00Z");

	private AccessTokenVersionStore tokenStore;
	private ConversationRepository conversationRepo;
	private ConversationParticipantRepository participantRepo;
	private GroupMembershipClient groupClient;
	private FriendshipClient friendshipClient;
	private MessageChannel channel;
	private StompAuthChannelInterceptor interceptor;

	@BeforeEach
	void setUp() {
		JwtProperties props = new JwtProperties();
		props.setSecret(SECRET);
		props.setIssuer(ISSUER);
		JwtValidationService jwtService = new JwtValidationService(props, Clock.fixed(NOW, ZoneOffset.UTC));
		tokenStore = mock(AccessTokenVersionStore.class);
		conversationRepo = mock(ConversationRepository.class);
		participantRepo = mock(ConversationParticipantRepository.class);
		groupClient = mock(GroupMembershipClient.class);
		friendshipClient = mock(FriendshipClient.class);
		channel = mock(MessageChannel.class);
		interceptor = new StompAuthChannelInterceptor(
				jwtService, tokenStore, conversationRepo, participantRepo, groupClient, friendshipClient);
	}

	@Test
	void connectValidatesJwtAndStoresSessionHeader() {
		UUID userId = UUID.randomUUID();
		when(tokenStore.validateTokenVersion(userId, 1L)).thenReturn(AccessTokenVersionStore.ValidationStatus.VALID);
		String token = token(userId, 1L);
		Map<String, Object> attrs = new HashMap<>();

		StompHeaderAccessor acc = StompHeaderAccessor.create(StompCommand.CONNECT);
		acc.setNativeHeader(HttpHeaders.AUTHORIZATION, "Bearer " + token);
		acc.setSessionAttributes(attrs);
		acc.setLeaveMutable(true);

		Message<?> res = interceptor.preSend(MessageBuilder.createMessage(new byte[0], acc.getMessageHeaders()), channel);
		assertNotNull(res);
		assertEquals("Bearer " + token, attrs.get(StompAuthChannelInterceptor.SESSION_AUTH_HEADER_KEY));
	}

	@Test
	void subscribeAllowsDirectParticipantAndRejectsOutsider() {
		UUID alice = UUID.randomUUID();
		UUID bob = UUID.randomUUID();
		UUID outsider = UUID.randomUUID();
		Conversation conv = Conversation.createDirect(UUID.randomUUID(), alice, bob, alice, NOW);
		when(conversationRepo.findById(conv.getId())).thenReturn(Optional.of(conv));
		when(participantRepo.existsByConversationIdAndUserId(conv.getId(), alice)).thenReturn(true);
		when(participantRepo.existsByConversationIdAndUserId(conv.getId(), bob)).thenReturn(true);
		when(participantRepo.existsByConversationIdAndUserId(conv.getId(), outsider)).thenReturn(false);
		when(friendshipClient.areFriends(alice, bob)).thenReturn(true);
		when(friendshipClient.areFriends(bob, alice)).thenReturn(false);

		String dest = "/topic/conversations." + conv.getId() + ".messages";
		assertNotNull(interceptor.preSend(subMsg(alice, dest), channel));
		assertThrows(MessagingException.class, () -> interceptor.preSend(subMsg(bob, dest), channel));
		assertThrows(MessagingException.class, () -> interceptor.preSend(subMsg(outsider, dest), channel));

		when(friendshipClient.areFriends(alice, bob))
				.thenThrow(new FriendshipVerificationUnavailableException("down"));
		assertThrows(MessagingException.class, () -> interceptor.preSend(subMsg(alice, dest), channel));
	}

	@Test
	void rejectsClientSendToTopicDestinations() {
		UUID alice = UUID.randomUUID();
		StompHeaderAccessor acc = StompHeaderAccessor.create(StompCommand.SEND);
		acc.setUser(new UsernamePasswordAuthenticationToken(alice.toString(), null, List.of()));
		acc.setDestination("/topic/conversations." + UUID.randomUUID() + ".messages");
		assertThrows(MessagingException.class,
				() -> interceptor.preSend(MessageBuilder.createMessage(new byte[0], acc.getMessageHeaders()), channel));
	}

	private Message<byte[]> subMsg(UUID userId, String dest) {
		StompHeaderAccessor acc = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
		acc.setUser(new UsernamePasswordAuthenticationToken(userId.toString(), null, List.of()));
		acc.setDestination(dest);
		acc.setSessionAttributes(new HashMap<>());
		return MessageBuilder.createMessage(new byte[0], acc.getMessageHeaders());
	}

	private String token(UUID sub, long ver) {
		SecretKey key = Keys.hmacShaKeyFor(SECRET.getBytes(StandardCharsets.UTF_8));
		return Jwts.builder()
				.id(UUID.randomUUID().toString())
				.issuer(ISSUER)
				.subject(sub.toString())
				.claim("tokenType", "ACCESS")
				.claim("roles", List.of("ROLE_USER"))
				.claim("ver", ver)
				.issuedAt(Date.from(NOW))
				.expiration(Date.from(NOW.plusSeconds(300)))
				.signWith(key, Jwts.SIG.HS256)
				.compact();
	}
}
