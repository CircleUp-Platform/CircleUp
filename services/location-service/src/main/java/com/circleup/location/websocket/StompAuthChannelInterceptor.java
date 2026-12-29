package com.circleup.location.websocket;

import com.circleup.location.client.GroupMembershipClient;
import com.circleup.location.client.GroupMembershipUnavailableException;
import com.circleup.location.security.AccessTokenVersionStore;
import com.circleup.location.security.JwtValidationService;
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
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Authenticates STOMP CONNECT frames using existing JWT and fail-closed Redis/Valkey token-version validation,
 * stores the validated Authorization Bearer header in STOMP session attributes for SUBSCRIBE forwarding,
 * authorizes SUBSCRIBE frames exclusively for {@code /topic/groups.{groupId}.location} after verifying
 * group membership through {@link GroupMembershipClient}, and clears session auth state on DISCONNECT.
 */
@Component
public class StompAuthChannelInterceptor implements ChannelInterceptor {

	static final String SESSION_AUTH_HEADER_KEY = "circleup.stomp.authorization";

	private static final Logger log = LoggerFactory.getLogger(StompAuthChannelInterceptor.class);
	private static final String BEARER_PREFIX = "Bearer ";
	private static final Pattern GROUP_LOCATION_TOPIC_PATTERN =
			Pattern.compile("^/topic/groups\\.([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\\.location$");

	private final JwtValidationService jwtValidationService;
	private final AccessTokenVersionStore tokenVersionStore;
	private final GroupMembershipClient groupMembershipClient;
	private final StompSessionRegistry sessionRegistry;

	public StompAuthChannelInterceptor(
			JwtValidationService jwtValidationService,
			AccessTokenVersionStore tokenVersionStore,
			GroupMembershipClient groupMembershipClient
	) {
		this(jwtValidationService, tokenVersionStore, groupMembershipClient, new StompSessionRegistry());
	}

	@Autowired
	public StompAuthChannelInterceptor(
			JwtValidationService jwtValidationService,
			AccessTokenVersionStore tokenVersionStore,
			GroupMembershipClient groupMembershipClient,
			StompSessionRegistry sessionRegistry
	) {
		this.jwtValidationService = Objects.requireNonNull(
				jwtValidationService, "jwtValidationService must not be null"
		);
		this.tokenVersionStore = Objects.requireNonNull(
				tokenVersionStore, "tokenVersionStore must not be null"
		);
		this.groupMembershipClient = Objects.requireNonNull(
				groupMembershipClient, "groupMembershipClient must not be null"
		);
		this.sessionRegistry = Objects.requireNonNull(
				sessionRegistry, "sessionRegistry must not be null"
		);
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
		} else if (StompCommand.UNSUBSCRIBE.equals(command)) {
			sessionRegistry.unregisterSubscription(accessor.getSessionId(), accessor.getSubscriptionId());
		} else if (StompCommand.SEND.equals(command)) {
			authorizeSend(accessor);
		} else if (StompCommand.DISCONNECT.equals(command)) {
			clearSessionAuth(accessor);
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
		Long tokenVersion;
		try {
			claims = jwtValidationService.parseAndValidateToken(token);
			userId = jwtValidationService.extractUserId(claims);
			tokenVersion = JwtValidationService.extractTokenVersion(claims);
		} catch (JwtValidationService.ExpiredTokenException ex) {
			throw new MessagingException("WebSocket access token has expired.", ex);
		} catch (JwtException | IllegalArgumentException ex) {
			throw new MessagingException("Invalid WebSocket authentication token.", ex);
		}

		if (tokenVersion == null) {
			throw new MessagingException("Invalid WebSocket authentication token.");
		}

		AccessTokenVersionStore.ValidationStatus status =
				tokenVersionStore.validateTokenVersion(userId, tokenVersion);
		if (status == AccessTokenVersionStore.ValidationStatus.UNAVAILABLE) {
			log.warn("Rejected STOMP CONNECT because Redis token revocation store is unavailable");
			throw new MessagingException("Authentication verification is temporarily unavailable.");
		}
		if (status != AccessTokenVersionStore.ValidationStatus.VALID) {
			throw new MessagingException("WebSocket access token has been revoked.");
		}

		List<SimpleGrantedAuthority> authorities = jwtValidationService.extractRoles(claims).stream()
				.map(SimpleGrantedAuthority::new)
				.toList();
		accessor.setUser(new UsernamePasswordAuthenticationToken(userId.toString(), null, authorities));

		Map<String, Object> sessionAttributes = accessor.getSessionAttributes();
		if (sessionAttributes != null) {
			sessionAttributes.put(SESSION_AUTH_HEADER_KEY, BEARER_PREFIX + token);
		}
		sessionRegistry.registerConnect(accessor.getSessionId(), userId, token, Instant.now());
	}

	private void authorizeSubscribe(StompHeaderAccessor accessor) {
		UUID userId = extractAuthenticatedUserId(accessor.getUser());
		UUID groupId = parseGroupIdFromDestination(accessor.getDestination());
		String authorizationHeader = extractSessionAuthorization(accessor);

		boolean isMember;
		try {
			isMember = groupMembershipClient.isGroupMember(groupId, userId, authorizationHeader);
		} catch (GroupMembershipUnavailableException ex) {
			log.warn("Rejected STOMP SUBSCRIBE because group membership verification is unavailable");
			throw new MessagingException("Group membership verification is temporarily unavailable.", ex);
		} catch (InsufficientAuthenticationException ex) {
			log.warn("Rejected STOMP SUBSCRIBE because group membership verification rejected authentication");
			throw new MessagingException("Authentication was rejected during group membership verification.", ex);
		}

		if (!isMember) {
			throw new MessagingException("You are not authorized to subscribe to this group's location stream.");
		}
		sessionRegistry.registerSubscribe(
				accessor.getSessionId(),
				accessor.getSubscriptionId(),
				groupId,
				Instant.now()
		);
	}

	private void authorizeSend(StompHeaderAccessor accessor) {
		String destination = accessor.getDestination();
		if (destination == null || destination.isBlank()) {
			throw new MessagingException("Destination is required for WebSocket SEND.");
		}
		String trimmed = destination.trim();
		if (trimmed.startsWith("/topic/") || trimmed.equals("/topic")
				|| trimmed.startsWith("/queue/") || trimmed.equals("/queue")
				|| trimmed.startsWith("/user/") || trimmed.equals("/user")) {
			log.warn("Rejected client STOMP SEND to broker destination");
			throw new MessagingException("Direct client SEND to broker destinations is not permitted.");
		}
	}

	private void clearSessionAuth(StompHeaderAccessor accessor) {
		sessionRegistry.unregisterSession(accessor.getSessionId());
		Map<String, Object> sessionAttributes = accessor.getSessionAttributes();
		if (sessionAttributes != null) {
			sessionAttributes.remove(SESSION_AUTH_HEADER_KEY);
		}
	}

	private String extractSessionAuthorization(StompHeaderAccessor accessor) {
		Map<String, Object> sessionAttributes = accessor.getSessionAttributes();
		if (sessionAttributes == null) {
			throw new MessagingException("Authentication is required for WebSocket SUBSCRIBE.");
		}
		Object raw = sessionAttributes.get(SESSION_AUTH_HEADER_KEY);
		if (!(raw instanceof String header) || header.isBlank() || !header.startsWith(BEARER_PREFIX)) {
			throw new MessagingException("Authentication is required for WebSocket SUBSCRIBE.");
		}
		return header;
	}

	private UUID extractAuthenticatedUserId(Principal principal) {
		if (principal == null || principal.getName() == null || principal.getName().isBlank()) {
			throw new MessagingException("Authentication is required for WebSocket SUBSCRIBE.");
		}
		try {
			return UUID.fromString(principal.getName());
		} catch (IllegalArgumentException ex) {
			throw new MessagingException("Invalid authenticated WebSocket identity.", ex);
		}
	}

	private UUID parseGroupIdFromDestination(String destination) {
		if (destination == null || destination.isBlank()) {
			throw new MessagingException("Subscription destination is required.");
		}
		Matcher matcher = GROUP_LOCATION_TOPIC_PATTERN.matcher(destination);
		if (!matcher.matches()) {
			throw new MessagingException("Invalid or disallowed subscription destination.");
		}
		try {
			return UUID.fromString(matcher.group(1));
		} catch (IllegalArgumentException ex) {
			throw new MessagingException("Invalid group identifier in subscription destination.", ex);
		}
	}
}
