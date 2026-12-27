package com.circleup.location.config;

import com.circleup.location.websocket.StompAuthChannelInterceptor;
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

	public static final String WS_ENDPOINT = "/api/location/ws";
	public static final String APP_PREFIX = "/app";
	public static final String TOPIC_PREFIX = "/topic";

	private final StompAuthChannelInterceptor stompAuthChannelInterceptor;
	private final LocationProperties locationProperties;

	public WebSocketConfig(
			StompAuthChannelInterceptor stompAuthChannelInterceptor,
			LocationProperties locationProperties
	) {
		this.stompAuthChannelInterceptor = Objects.requireNonNull(
				stompAuthChannelInterceptor, "stompAuthChannelInterceptor must not be null"
		);
		this.locationProperties = Objects.requireNonNull(
				locationProperties, "locationProperties must not be null"
		);
	}

	@Override
	public void configureMessageBroker(MessageBrokerRegistry registry) {
		registry.enableSimpleBroker(TOPIC_PREFIX);
		registry.setApplicationDestinationPrefixes(APP_PREFIX);
	}

	@Override
	public void registerStompEndpoints(StompEndpointRegistry registry) {
		String[] allowedOrigins = resolveAllowedOrigins(locationProperties.getWebsocket().getAllowedOrigins());
		registry.addEndpoint(WS_ENDPOINT).setAllowedOrigins(allowedOrigins);
	}

	@Override
	public void configureClientInboundChannel(ChannelRegistration registration) {
		registration.interceptors(stompAuthChannelInterceptor);
	}

	static String[] resolveAllowedOrigins(List<String> configuredOrigins) {
		if (configuredOrigins == null || configuredOrigins.isEmpty()) {
			throw new IllegalStateException("At least one WebSocket allowed origin must be configured.");
		}
		List<String> normalized = configuredOrigins.stream()
				.filter(Objects::nonNull)
				.map(String::trim)
				.filter(origin -> !origin.isEmpty())
				.toList();
		if (normalized.isEmpty()) {
			throw new IllegalStateException("At least one WebSocket allowed origin must be configured.");
		}
		if (normalized.contains("*")) {
			throw new IllegalStateException("Wildcard '*' is not allowed in circleup.location.websocket.allowed-origins.");
		}
		return normalized.toArray(String[]::new);
	}
}
