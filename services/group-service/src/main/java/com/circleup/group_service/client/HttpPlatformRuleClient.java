package com.circleup.group_service.client;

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

    private record CacheEntry(OptionalLong value, Instant loadedAt) {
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
        if (!enabled) {
            return OptionalLong.empty();
        }
        String cacheKey = ruleKey + "|" + (region == null ? "" : region) + "|" + (organizationId == null ? "" : organizationId);
        Instant now = Instant.now();
        CacheEntry entry = cache.get(cacheKey);
        if (entry != null && entry.isFresh(now)) {
            return entry.value();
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
                    .header("X-Caller-Service", "group-service")
                    .retrieve()
                    .body(ResolvedRulePayload.class);
            if (payload == null) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Invalid response from platform rules service.");
            }
            OptionalLong parsed = OptionalLong.empty();
            if (payload.matched() && payload.value() != null && !payload.value().isBlank()) {
                parsed = OptionalLong.of(Long.parseLong(payload.value().trim()));
            }
            cache.put(cacheKey, new CacheEntry(parsed, now));
            return parsed;
        } catch (NumberFormatException ex) {
            log.error("Malformed numeric rule value returned for key={}", ruleKey);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Platform rule value is invalid.");
        } catch (RestClientException ex) {
            log.error("Failed to resolve platform rule key={} from Auth Service", ruleKey);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Platform rule verification is temporarily unavailable.");
        }
    }

    @Override
    public Optional<UserEligibility> getUserEligibility(String userId) {
        if (!enabled) {
            return Optional.empty();
        }
        if (serviceToken.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Platform rule service token is not configured.");
        }
        try {
            UserEligibility eligibility = restClient.get()
                    .uri("/internal/rules/eligibility/{userId}", userId)
                    .header("X-Internal-Service-Token", serviceToken)
                    .header("X-Caller-Service", "group-service")
                    .retrieve()
                    .body(UserEligibility.class);
            if (eligibility == null) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Invalid eligibility response from Auth Service.");
            }
            return Optional.of(eligibility);
        } catch (RestClientException ex) {
            log.error("Failed to resolve age eligibility for userId={} from Auth Service", userId);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Age eligibility verification is temporarily unavailable.");
        }
    }

    public void invalidateCache() {
        cache.clear();
    }
}
