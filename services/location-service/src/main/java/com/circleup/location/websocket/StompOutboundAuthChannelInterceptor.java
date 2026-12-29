package com.circleup.location.websocket;

import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;

import java.util.Objects;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Outbound STOMP channel interceptor that performs a final authorization check immediately
 * before delivering any private group location MESSAGE frame to a WebSocket session.
 * Prevents queued or racing broadcasts from reaching revoked or unsubscribed sessions.
 */
@Component
public class StompOutboundAuthChannelInterceptor implements ChannelInterceptor {

	private static final Pattern GROUP_LOCATION_TOPIC_PATTERN =
			Pattern.compile("^/topic/groups\\.([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\\.location$");

	private final StompSessionRegistry sessionRegistry;

	public StompOutboundAuthChannelInterceptor(StompSessionRegistry sessionRegistry) {
		this.sessionRegistry = Objects.requireNonNull(sessionRegistry, "sessionRegistry must not be null");
	}

	@Override
	public Message<?> preSend(Message<?> message, MessageChannel channel) {
		StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
		if (accessor == null || !StompCommand.MESSAGE.equals(accessor.getCommand())) {
			return message;
		}
		String destination = accessor.getDestination();
		if (destination == null) {
			return message;
		}
		Matcher matcher = GROUP_LOCATION_TOPIC_PATTERN.matcher(destination);
		if (!matcher.matches()) {
			return message;
		}
		UUID groupId = UUID.fromString(matcher.group(1));
		String sessionId = accessor.getSessionId();
		if (!sessionRegistry.isAuthorizedForGroup(sessionId, groupId)) {
			return null;
		}
		return message;
	}
}
