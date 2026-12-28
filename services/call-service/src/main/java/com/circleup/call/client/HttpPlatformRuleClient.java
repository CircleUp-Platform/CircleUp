package com.circleup.call.client;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Short-TTL cached HTTP client calling Auth Service's protected /internal/rules/resolve endpoint.
 * Fails closed (HTTP 503) when enabled and Auth Service is unreachable or returns malformed data.
 */
@Component
public class HttpPlatformRuleClient implements PlatformRuleClient {

	private static final Logger log = LoggerFactory.getLogger(HttpPlatformRuleClient.class);
	private static final Duration CACHE_TTL = Duration.ofSeconds(15);

	private final boolean enabled;
	private final String serviceToken;
	private final RestClient restClient;
	private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();

	private record CacheEntry(ResolvedRulePayload payload, Instant loadedAt) {
		boolean isFresh(Instant now) {
			return Duration.between(loadedAt, now).compareTo(CACHE_TTL) < 0;
		}
	}

	@JsonIgnoreProperties(ignoreUnknown = true)
	private record ResolvedRulePayload(
			String ruleKey,
			boolean matched,
			String valueType,
			String value,
			Long version
	) {
	}

	public HttpPlatformRuleClient(
			@Value("${circleup.rules.enabled:false}") boolean enabled,
			@Value("${circleup.rules.auth-service-url:http://circleup-auth:8081}") String authServiceUrl,
			@Value("${circleup.internal-rules.service-token:}") String serviceToken
	) {
		this.enabled = enabled;
		this.serviceToken = serviceToken != null ? serviceToken.trim() : "";
		SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
		factory.setConnectTimeout(Duration.ofSeconds(3));
		factory.setReadTimeout(Duration.ofSeconds(3));
		this.restClient = RestClient.builder()
				.baseUrl(authServiceUrl)
				.requestFactory(factory)
				.build();
	}

	@Override
	public boolean isEnabled() {
		return enabled;
	}

	@Override
	public OptionalLong getOptionalLongRule(String ruleKey, String region, String organizationId) {
		ResolvedRulePayload payload = fetch(ruleKey, region, organizationId);
		if (payload == null || !payload.matched() || payload.value() == null || payload.value().isBlank()) {
			return OptionalLong.empty();
		}
		try {
			return OptionalLong.of(Long.parseLong(payload.value().trim()));
		} catch (NumberFormatException ex) {
			log.error("Malformed numeric rule value returned for key={}", ruleKey);
			throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Platform rule value is invalid.");
		}
	}

	@Override
	public Optional<Boolean> getOptionalBooleanRule(String ruleKey, String region, String organizationId) {
		ResolvedRulePayload payload = fetch(ruleKey, region, organizationId);
		if (payload == null || !payload.matched() || payload.value() == null || payload.value().isBlank()) {
			return Optional.empty();
		}
		String trimmed = payload.value().trim().toLowerCase();
		if (!"true".equals(trimmed) && !"false".equals(trimmed)) {
			log.error("Malformed boolean rule value returned for key={}", ruleKey);
			throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Platform rule value is invalid.");
		}
		return Optional.of(Boolean.parseBoolean(trimmed));
	}

	private ResolvedRulePayload fetch(String ruleKey, String region, String organizationId) {
		if (!enabled) {
			return null;
		}
		String cacheKey = ruleKey + "|" + (region == null ? "" : region) + "|" + (organizationId == null ? "" : organizationId);
		Instant now = Instant.now();
		CacheEntry entry = cache.get(cacheKey);
		if (entry != null && entry.isFresh(now)) {
			return entry.payload();
		}
		if (serviceToken.isEmpty()) {
			throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Platform rule service token is not configured.");
		}
		try {
			ResolvedRulePayload payload = restClient.get()
					.uri(uriBuilder -> {
						var b = uriBuilder.path("/internal/rules/resolve").queryParam("ruleKey", ruleKey);
						if (region != null && !region.isBlank()) b.queryParam("region", region);
						if (organizationId != null && !organizationId.isBlank()) b.queryParam("organizationId", organizationId);
						return b.build();
					})
					.header("X-Internal-Service-Token", serviceToken)
					.header("X-Caller-Service", "call-service")
					.retrieve()
					.body(ResolvedRulePayload.class);
			if (payload == null) {
				throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Invalid response from platform rules service.");
			}
			cache.put(cacheKey, new CacheEntry(payload, now));
			return payload;
		} catch (RestClientException ex) {
			log.error("Failed to resolve platform rule key={} from Auth Service", ruleKey);
			throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Platform rule verification is temporarily unavailable.");
		}
	}

	public void invalidateCache() {
		cache.clear();
	}
}
