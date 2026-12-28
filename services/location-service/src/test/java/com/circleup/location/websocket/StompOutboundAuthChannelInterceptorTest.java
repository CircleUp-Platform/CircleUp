package com.circleup.location.websocket;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

class StompOutboundAuthChannelInterceptorTest {

	private static Message<byte[]> outboundLocationMessage(String sessionId, UUID groupId) {
		StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.MESSAGE);
		accessor.setSessionId(sessionId);
		accessor.setDestination("/topic/groups." + groupId + ".location");
		accessor.setLeaveMutable(true);
		return MessageBuilder.createMessage(new byte[]{'{'}, accessor.getMessageHeaders());
	}

	@Test
	void allowsAuthorizedSubscriberAndDropsRevokedSubscriber() {
		StompSessionRegistry registry = new StompSessionRegistry();
		StompOutboundAuthChannelInterceptor interceptor = new StompOutboundAuthChannelInterceptor(registry);
		MessageChannel channel = mock(MessageChannel.class);
		UUID userId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();

		registry.registerConnect("s-1", userId, "tok", Instant.now());
		registry.registerSubscribe("s-1", "sub-1", groupId, Instant.now());

		assertThat(interceptor.preSend(outboundLocationMessage("s-1", groupId), channel)).isNotNull();

		registry.revokeSession("s-1", "TOKEN_REVOKED");
		assertThat(interceptor.preSend(outboundLocationMessage("s-1", groupId), channel)).isNull();
	}

	@Test
	void dropsMessageForUnsubscribedOrUnknownSession() {
		StompSessionRegistry registry = new StompSessionRegistry();
		StompOutboundAuthChannelInterceptor interceptor = new StompOutboundAuthChannelInterceptor(registry);
		MessageChannel channel = mock(MessageChannel.class);
		UUID groupId = UUID.randomUUID();

		assertThat(interceptor.preSend(outboundLocationMessage("unknown", groupId), channel)).isNull();
	}
}
