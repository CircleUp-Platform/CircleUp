package com.circleup.chat.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

@ConfigurationProperties(prefix = "circleup.chat")
public class ChatProperties {

	private WebSocket websocket = new WebSocket();

	public WebSocket getWebsocket() {
		return websocket;
	}

	public void setWebsocket(WebSocket websocket) {
		this.websocket = websocket;
	}

	public static class WebSocket {
		private List<String> allowedOrigins = new ArrayList<>(List.of(
				"http://localhost:5173",
				"http://127.0.0.1:5173"
		));

		public List<String> getAllowedOrigins() {
			return allowedOrigins;
		}

		public void setAllowedOrigins(List<String> allowedOrigins) {
			this.allowedOrigins = allowedOrigins;
		}
	}

	@ConfigurationProperties(prefix = "circleup.group-service")
	public static class GroupServiceProperties {
		private String baseUrl = "http://circleup-group:8083";
		private Duration connectTimeout = Duration.ofSeconds(2);
		private Duration readTimeout = Duration.ofSeconds(3);

		public String getBaseUrl() { return baseUrl; }
		public void setBaseUrl(String baseUrl) { this.baseUrl = baseUrl; }
		public Duration getConnectTimeout() { return connectTimeout; }
		public void setConnectTimeout(Duration connectTimeout) { this.connectTimeout = connectTimeout; }
		public Duration getReadTimeout() { return readTimeout; }
		public void setReadTimeout(Duration readTimeout) { this.readTimeout = readTimeout; }
	}

	@ConfigurationProperties(prefix = "circleup.user-service")
	public static class UserServiceProperties {
		private String baseUrl = "http://circleup-user:8081";
		private Duration connectTimeout = Duration.ofSeconds(2);
		private Duration readTimeout = Duration.ofSeconds(3);

		public String getBaseUrl() { return baseUrl; }
		public void setBaseUrl(String baseUrl) { this.baseUrl = baseUrl; }
		public Duration getConnectTimeout() { return connectTimeout; }
		public void setConnectTimeout(Duration connectTimeout) { this.connectTimeout = connectTimeout; }
		public Duration getReadTimeout() { return readTimeout; }
		public void setReadTimeout(Duration readTimeout) { this.readTimeout = readTimeout; }
	}
}
