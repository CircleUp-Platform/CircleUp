package com.circleup.location.config;

import com.circleup.location.websocket.StompAuthChannelInterceptor;
import com.circleup.location.websocket.StompOutboundAuthChannelInterceptor;
import com.circleup.location.websocket.StompSessionRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;

import java.util.List;
import java.util.Objects;

@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

	public static final String WS_ENDPOINT = "/api/location/ws";
	public static final String APP_PREFIX = "/app";
	public static final String TOPIC_PREFIX = "/topic";

	private final StompAuthChannelInterceptor stompAuthChannelInterceptor;
	private final StompOutboundAuthChannelInterceptor stompOutboundAuthChannelInterceptor;
	private final StompSessionRegistry stompSessionRegistry;
	private final LocationProperties locationProperties;

	public WebSocketConfig(
			StompAuthChannelInterceptor stompAuthChannelInterceptor,
			LocationProperties locationProperties
	) {
		this(
				stompAuthChannelInterceptor,
				new StompOutboundAuthChannelInterceptor(new StompSessionRegistry()),
				new StompSessionRegistry(),
				locationProperties
		);
	}

	@Autowired
	public WebSocketConfig(
			StompAuthChannelInterceptor stompAuthChannelInterceptor,
			StompOutboundAuthChannelInterceptor stompOutboundAuthChannelInterceptor,
			StompSessionRegistry stompSessionRegistry,
			LocationProperties locationProperties
	) {
		this.stompAuthChannelInterceptor = Objects.requireNonNull(
				stompAuthChannelInterceptor, "stompAuthChannelInterceptor must not be null"
		);
		this.stompOutboundAuthChannelInterceptor = Objects.requireNonNull(
				stompOutboundAuthChannelInterceptor, "stompOutboundAuthChannelInterceptor must not be null"
		);
		this.stompSessionRegistry = Objects.requireNonNull(
				stompSessionRegistry, "stompSessionRegistry must not be null"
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

	@Override
	public void configureClientOutboundChannel(ChannelRegistration registration) {
		registration.interceptors(stompOutboundAuthChannelInterceptor);
	}

	@Override
	public void configureWebSocketTransport(WebSocketTransportRegistration registry) {
		registry.addDecoratorFactory((WebSocketHandler handler) -> new WebSocketHandlerDecorator(handler) {
			@Override
			public void afterConnectionEstablished(WebSocketSession session) throws Exception {
				stompSessionRegistry.registerWebSocketSession(session);
				super.afterConnectionEstablished(session);
			}

			@Override
			public void afterConnectionClosed(WebSocketSession session, CloseStatus closeStatus) throws Exception {
				stompSessionRegistry.unregisterSession(session.getId());
				super.afterConnectionClosed(session, closeStatus);
			}
		});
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
