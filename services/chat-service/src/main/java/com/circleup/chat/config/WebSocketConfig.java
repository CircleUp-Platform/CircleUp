package com.circleup.chat.config;

import com.circleup.chat.websocket.StompAuthChannelInterceptor;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

import java.util.List;
import java.util.Objects;

@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

	public static final String WS_ENDPOINT = "/api/chat/ws";
	public static final String APP_PREFIX = "/app";
	public static final String TOPIC_PREFIX = "/topic";

	private final StompAuthChannelInterceptor interceptor;
	private final ChatProperties chatProperties;

	public WebSocketConfig(StompAuthChannelInterceptor interceptor, ChatProperties chatProperties) {
		this.interceptor = Objects.requireNonNull(interceptor);
		this.chatProperties = Objects.requireNonNull(chatProperties);
	}

	@Override
	public void configureMessageBroker(MessageBrokerRegistry registry) {
		registry.enableSimpleBroker(TOPIC_PREFIX);
		registry.setApplicationDestinationPrefixes(APP_PREFIX);
	}

	@Override
	public void registerStompEndpoints(StompEndpointRegistry registry) {
		String[] allowed = resolveAllowedOrigins(chatProperties.getWebsocket().getAllowedOrigins());
		registry.addEndpoint(WS_ENDPOINT).setAllowedOrigins(allowed);
	}

	@Override
	public void configureClientInboundChannel(ChannelRegistration registration) {
		registration.interceptors(interceptor);
	}

	static String[] resolveAllowedOrigins(List<String> origins) {
		if (origins == null || origins.isEmpty()) {
			throw new IllegalStateException("At least one WebSocket allowed origin must be configured.");
		}
		List<String> normalized = origins.stream()
				.filter(Objects::nonNull)
				.map(String::trim)
				.filter(s -> !s.isEmpty())
				.toList();
		if (normalized.isEmpty() || normalized.contains("*")) {
			throw new IllegalStateException("Wildcard or empty WebSocket allowed origins are not permitted.");
		}
		return normalized.toArray(String[]::new);
	}
}
