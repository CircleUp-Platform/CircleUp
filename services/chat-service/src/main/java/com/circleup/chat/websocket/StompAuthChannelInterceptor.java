package com.circleup.chat.websocket;

import com.circleup.chat.client.FriendshipClient;
import com.circleup.chat.client.FriendshipVerificationUnavailableException;
import com.circleup.chat.client.GroupMembershipClient;
import com.circleup.chat.client.HttpGroupMembershipClient;
import com.circleup.chat.entity.Conversation;
import com.circleup.chat.entity.ConversationType;
import com.circleup.chat.repository.ConversationParticipantRepository;
import com.circleup.chat.repository.ConversationRepository;
import com.circleup.chat.security.AccessTokenVersionStore;
import com.circleup.chat.security.JwtValidationService;
import com.circleup.chat.service.ChatPresenceService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Component;

import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
public class StompAuthChannelInterceptor implements ChannelInterceptor {

	static final String SESSION_AUTH_HEADER_KEY = "circleup.chat.stomp.authorization";

	private static final Logger log = LoggerFactory.getLogger(StompAuthChannelInterceptor.class);
	private static final String BEARER_PREFIX = "Bearer ";
	private static final Pattern CONVERSATION_TOPIC_PATTERN =
			Pattern.compile("^/topic/conversations\\.([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\\.messages$");

	private final JwtValidationService jwtValidationService;
	private final AccessTokenVersionStore tokenVersionStore;
	private final ConversationRepository conversationRepository;
	private final ConversationParticipantRepository participantRepository;
	private final GroupMembershipClient groupMembershipClient;
	private final FriendshipClient friendshipClient;
	private final ChatPresenceService presenceService;

	@Autowired
	public StompAuthChannelInterceptor(
			JwtValidationService jwtValidationService,
			AccessTokenVersionStore tokenVersionStore,
			ConversationRepository conversationRepository,
			ConversationParticipantRepository participantRepository,
			GroupMembershipClient groupMembershipClient,
			FriendshipClient friendshipClient,
			ChatPresenceService presenceService
	) {
		this.jwtValidationService = Objects.requireNonNull(jwtValidationService);
		this.tokenVersionStore = Objects.requireNonNull(tokenVersionStore);
		this.conversationRepository = Objects.requireNonNull(conversationRepository);
		this.participantRepository = Objects.requireNonNull(participantRepository);
		this.groupMembershipClient = Objects.requireNonNull(groupMembershipClient);
		this.friendshipClient = Objects.requireNonNull(friendshipClient);
		this.presenceService = presenceService;
	}

	public StompAuthChannelInterceptor(
			JwtValidationService jwtValidationService,
			AccessTokenVersionStore tokenVersionStore,
			ConversationRepository conversationRepository,
			ConversationParticipantRepository participantRepository,
			GroupMembershipClient groupMembershipClient,
			FriendshipClient friendshipClient
	) {
		this(jwtValidationService, tokenVersionStore, conversationRepository,
				participantRepository, groupMembershipClient, friendshipClient, null);
	}

	@Override
	public Message<?> preSend(Message<?> message, MessageChannel channel) {
		StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
		if (accessor == null || accessor.getCommand() == null) {
			return message;
		}
		StompCommand command = accessor.getCommand();
		if (StompCommand.CONNECT.equals(command)) {
			authenticateConnect(accessor);
		} else if (StompCommand.SUBSCRIBE.equals(command)) {
			authorizeSubscribe(accessor);
		} else if (StompCommand.SEND.equals(command)) {
			rejectBrokerSend(accessor);
		} else if (StompCommand.DISCONNECT.equals(command)) {
			if (presenceService != null && accessor.getUser() != null) {
				try {
					presenceService.markOffline(UUID.fromString(accessor.getUser().getName()));
				} catch (IllegalArgumentException ignored) {
					// ignore malformed principal
				}
			}
			Map<String, Object> attrs = accessor.getSessionAttributes();
			if (attrs != null) {
				attrs.remove(SESSION_AUTH_HEADER_KEY);
			}
		}
		return message;
	}

	private void authenticateConnect(StompHeaderAccessor accessor) {
		String authHeader = accessor.getFirstNativeHeader(HttpHeaders.AUTHORIZATION);
		if (authHeader == null || !authHeader.startsWith(BEARER_PREFIX)) {
			throw new MessagingException("Authorization Bearer token is required for WebSocket CONNECT.");
		}
		String token = authHeader.substring(BEARER_PREFIX.length()).trim();
		if (token.isEmpty()) {
			throw new MessagingException("Invalid WebSocket authentication token.");
		}
		Jwt claims;
		UUID userId;
		Long version;
		try {
			claims = jwtValidationService.parseAndValidateToken(token);
			userId = jwtValidationService.extractUserId(claims);
			version = JwtValidationService.extractTokenVersion(claims);
		} catch (JwtValidationService.ExpiredTokenException ex) {
			throw new MessagingException("WebSocket access token has expired.", ex);
		} catch (JwtException | IllegalArgumentException ex) {
			throw new MessagingException("Invalid WebSocket authentication token.", ex);
		}
		if (version == null) {
			throw new MessagingException("Invalid WebSocket authentication token.");
		}
		AccessTokenVersionStore.ValidationStatus status = tokenVersionStore.validateTokenVersion(userId, version);
		if (status == AccessTokenVersionStore.ValidationStatus.UNAVAILABLE) {
			throw new MessagingException("Authentication verification is temporarily unavailable.");
		}
		if (status != AccessTokenVersionStore.ValidationStatus.VALID) {
			throw new MessagingException("WebSocket access token has been revoked.");
		}
		List<SimpleGrantedAuthority> authorities = jwtValidationService.extractRoles(claims).stream()
				.map(SimpleGrantedAuthority::new)
				.toList();
		accessor.setUser(new UsernamePasswordAuthenticationToken(userId.toString(), null, authorities));
		if (presenceService != null) {
			presenceService.markOnline(userId);
		}
		Map<String, Object> attrs = accessor.getSessionAttributes();
		if (attrs != null) {
			attrs.put(SESSION_AUTH_HEADER_KEY, BEARER_PREFIX + token);
		}
	}

	private void authorizeSubscribe(StompHeaderAccessor accessor) {
		UUID userId = extractUserId(accessor.getUser());
		UUID conversationId = parseConversationId(accessor.getDestination());
		Conversation conversation = conversationRepository.findById(conversationId)
				.orElseThrow(() -> new MessagingException("Conversation not found."));
		if (conversation.getType() == ConversationType.GROUP) {
			String authHeader = extractSessionAuth(accessor);
			boolean member;
			try {
				member = groupMembershipClient.isGroupMember(conversation.getGroupId(), userId, authHeader);
			} catch (HttpGroupMembershipClient.ServiceUnavailableException | InsufficientAuthenticationException ex) {
				log.warn("Rejected chat STOMP SUBSCRIBE due to group membership check failure");
				throw new MessagingException("Group membership verification failed.", ex);
			}
			if (!member) {
				throw new MessagingException("Not authorized to subscribe to this group conversation.");
			}
			return;
		}
		if (!participantRepository.existsByConversationIdAndUserId(conversationId, userId)) {
			throw new MessagingException("Not authorized to subscribe to this conversation.");
		}
		UUID otherUserId = conversation.getDirectUserA().equals(userId)
				? conversation.getDirectUserB()
				: conversation.getDirectUserA();
		boolean friends;
		try {
			friends = friendshipClient.areFriends(userId, otherUserId);
		} catch (FriendshipVerificationUnavailableException ex) {
			log.warn("Rejected chat STOMP SUBSCRIBE due to friendship verification failure");
			throw new MessagingException("Friendship verification failed.", ex);
		}
		if (!friends) {
			throw new MessagingException("Direct messaging is only allowed between accepted friends.");
		}
	}

	private void rejectBrokerSend(StompHeaderAccessor accessor) {
		String dest = accessor.getDestination();
		if (dest == null || dest.isBlank()) {
			throw new MessagingException("Destination is required for WebSocket SEND.");
		}
		String trimmed = dest.trim();
		if (trimmed.startsWith("/topic/") || trimmed.equals("/topic")
				|| trimmed.startsWith("/queue/") || trimmed.equals("/queue")
				|| trimmed.startsWith("/user/") || trimmed.equals("/user")) {
			log.warn("Rejected client STOMP SEND to broker destination");
			throw new MessagingException("Direct client SEND to broker destinations is not permitted.");
		}
	}

	private static String extractSessionAuth(StompHeaderAccessor accessor) {
		Map<String, Object> attrs = accessor.getSessionAttributes();
		Object raw = attrs != null ? attrs.get(SESSION_AUTH_HEADER_KEY) : null;
		if (!(raw instanceof String header) || !header.startsWith(BEARER_PREFIX)) {
			throw new MessagingException("Authentication is required for WebSocket SUBSCRIBE.");
		}
		return header;
	}

	private static UUID extractUserId(Principal principal) {
		if (principal == null || principal.getName() == null || principal.getName().isBlank()) {
			throw new MessagingException("Authentication is required.");
		}
		return UUID.fromString(principal.getName());
	}

	private static UUID parseConversationId(String dest) {
		if (dest == null || dest.isBlank()) {
			throw new MessagingException("Subscription destination is required.");
		}
		Matcher matcher = CONVERSATION_TOPIC_PATTERN.matcher(dest);
		if (!matcher.matches()) {
			throw new MessagingException("Invalid or disallowed chat subscription destination.");
		}
		return UUID.fromString(matcher.group(1));
	}
}
