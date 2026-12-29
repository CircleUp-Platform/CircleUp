package com.circleup.location.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

/**
 * Configuration properties governing Location Service sharing sessions,
 * coordinate validation, rate limiting, and scheduled session expiration.
 */
@Component
@ConfigurationProperties(prefix = "circleup.location")
public class LocationProperties {

	private Duration defaultDuration = Duration.ofMinutes(60);
	private Duration minDuration = Duration.ofMinutes(5);
	private Duration maxDuration = Duration.ofHours(8);
	private double maxAccuracyMeters = 5000.0;
	private Duration minUpdateInterval = Duration.ofSeconds(2);
	private String redisKeyPrefix = "circleup:location";
	private Cleanup cleanup = new Cleanup();
	private WebSocket websocket = new WebSocket();

	public Duration getDefaultDuration() {
		return defaultDuration;
	}

	public void setDefaultDuration(Duration defaultDuration) {
		this.defaultDuration = defaultDuration;
	}

	public Duration getMinDuration() {
		return minDuration;
	}

	public void setMinDuration(Duration minDuration) {
		this.minDuration = minDuration;
	}

	public Duration getMaxDuration() {
		return maxDuration;
	}

	public void setMaxDuration(Duration maxDuration) {
		this.maxDuration = maxDuration;
	}

	public double getMaxAccuracyMeters() {
		return maxAccuracyMeters;
	}

	public void setMaxAccuracyMeters(double maxAccuracyMeters) {
		this.maxAccuracyMeters = maxAccuracyMeters;
	}

	public Duration getMinUpdateInterval() {
		return minUpdateInterval;
	}

	public void setMinUpdateInterval(Duration minUpdateInterval) {
		this.minUpdateInterval = minUpdateInterval;
	}

	public String getRedisKeyPrefix() {
		return redisKeyPrefix;
	}

	public void setRedisKeyPrefix(String redisKeyPrefix) {
		this.redisKeyPrefix = redisKeyPrefix;
	}

	public Cleanup getCleanup() {
		return cleanup;
	}

	public void setCleanup(Cleanup cleanup) {
		this.cleanup = cleanup;
	}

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
		private boolean revalidationEnabled = true;
		private Duration jwtRevalidationInterval = Duration.ofSeconds(15);
		private Duration membershipRevalidationInterval = Duration.ofSeconds(30);

		public List<String> getAllowedOrigins() {
			return allowedOrigins;
		}

		public void setAllowedOrigins(List<String> allowedOrigins) {
			this.allowedOrigins = allowedOrigins;
		}

		public boolean isRevalidationEnabled() {
			return revalidationEnabled;
		}

		public void setRevalidationEnabled(boolean revalidationEnabled) {
			this.revalidationEnabled = revalidationEnabled;
		}

		public Duration getJwtRevalidationInterval() {
			return jwtRevalidationInterval;
		}

		public void setJwtRevalidationInterval(Duration jwtRevalidationInterval) {
			this.jwtRevalidationInterval = jwtRevalidationInterval;
		}

		public Duration getMembershipRevalidationInterval() {
			return membershipRevalidationInterval;
		}

		public void setMembershipRevalidationInterval(Duration membershipRevalidationInterval) {
			this.membershipRevalidationInterval = membershipRevalidationInterval;
		}
	}

	public static class Cleanup {

		private boolean enabled = true;
		private Duration interval = Duration.ofMinutes(1);
		private int batchSize = 100;

		public boolean isEnabled() {
			return enabled;
		}

		public void setEnabled(boolean enabled) {
			this.enabled = enabled;
		}

		public Duration getInterval() {
			return interval;
		}

		public void setInterval(Duration interval) {
			this.interval = interval;
		}

		public int getBatchSize() {
			return batchSize;
		}

		public void setBatchSize(int batchSize) {
			this.batchSize = batchSize;
		}
	}
}
