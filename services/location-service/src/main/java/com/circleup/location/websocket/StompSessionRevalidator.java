package com.circleup.location.websocket;

import com.circleup.location.client.GroupMembershipClient;
import com.circleup.location.client.GroupMembershipUnavailableException;
import com.circleup.location.config.LocationProperties;
import com.circleup.location.security.AccessTokenVersionStore;
import com.circleup.location.security.JwtValidationService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * Periodically revalidates JWT/token-version state and active group memberships for
 * long-lived STOMP WebSocket sessions. Fails closed on any expiration, revocation,
 * membership loss, Valkey outage, or Group Service unavailability.
 */
@Component
public class StompSessionRevalidator {

	private static final Logger log = LoggerFactory.getLogger(StompSessionRevalidator.class);
	private static final String BEARER_PREFIX = "Bearer ";

	private final StompSessionRegistry sessionRegistry;
	private final JwtValidationService jwtValidationService;
	private final AccessTokenVersionStore tokenVersionStore;
	private final GroupMembershipClient groupMembershipClient;
	private final LocationProperties properties;
	private final Clock clock;

	@Autowired
	public StompSessionRevalidator(
			StompSessionRegistry sessionRegistry,
			JwtValidationService jwtValidationService,
			AccessTokenVersionStore tokenVersionStore,
			GroupMembershipClient groupMembershipClient,
			LocationProperties properties
	) {
		this(
				sessionRegistry,
				jwtValidationService,
				tokenVersionStore,
				groupMembershipClient,
				properties,
				Clock.systemUTC()
		);
	}

	public StompSessionRevalidator(
			StompSessionRegistry sessionRegistry,
			JwtValidationService jwtValidationService,
			AccessTokenVersionStore tokenVersionStore,
			GroupMembershipClient groupMembershipClient,
			LocationProperties properties,
			Clock clock
	) {
		this.sessionRegistry = Objects.requireNonNull(sessionRegistry, "sessionRegistry must not be null");
		this.jwtValidationService = Objects.requireNonNull(jwtValidationService, "jwtValidationService must not be null");
		this.tokenVersionStore = Objects.requireNonNull(tokenVersionStore, "tokenVersionStore must not be null");
		this.groupMembershipClient = Objects.requireNonNull(groupMembershipClient, "groupMembershipClient must not be null");
		this.properties = Objects.requireNonNull(properties, "properties must not be null");
		this.clock = Objects.requireNonNull(clock, "clock must not be null");
	}

	@Scheduled(fixedDelayString = "${circleup.location.websocket.revalidation-tick-ms:5000}")
	public int revalidateActiveSessions() {
		if (!properties.getWebsocket().isRevalidationEnabled()) {
			return 0;
		}
		Instant now = clock.instant();
		Duration jwtInterval = properties.getWebsocket().getJwtRevalidationInterval();
		Duration membershipInterval = properties.getWebsocket().getMembershipRevalidationInterval();
		int revokedCount = 0;

		for (StompSessionRegistry.SessionEntry entry : List.copyOf(sessionRegistry.activeSessions())) {
			if (entry.isRevoked()) {
				continue;
			}
			String token = entry.token();
			if (token == null || token.isBlank()) {
				sessionRegistry.revokeSession(entry.sessionId(), "MISSING_TOKEN");
				revokedCount++;
				continue;
			}

			if (Duration.between(entry.lastJwtCheckedAt(), now).compareTo(jwtInterval) >= 0) {
				String jwtFailureReason = validateJwtAndRevocation(entry.userId(), token);
				if (jwtFailureReason != null) {
					sessionRegistry.revokeSession(entry.sessionId(), jwtFailureReason);
					revokedCount++;
					continue;
				}
				entry.markJwtChecked(now);
			}

			for (UUID groupId : entry.subscribedGroupIds()) {
				if (entry.isRevoked()) {
					break;
				}
				if (Duration.between(entry.lastMembershipCheckedAt(groupId), now).compareTo(membershipInterval) >= 0) {
					String membershipFailure = validateMembership(groupId, entry.userId(), token);
					if (membershipFailure != null) {
						sessionRegistry.revokeGroupSubscription(entry.sessionId(), groupId, membershipFailure);
						if (entry.isRevoked()) {
							revokedCount++;
						}
					} else {
						entry.markMembershipChecked(groupId, now);
					}
				}
			}
		}

		return revokedCount;
	}

	private String validateJwtAndRevocation(UUID expectedUserId, String token) {
		try {
			Jwt claims = jwtValidationService.parseAndValidateToken(token);
			UUID tokenUserId = jwtValidationService.extractUserId(claims);
			if (!expectedUserId.equals(tokenUserId)) {
				return "SUBJECT_MISMATCH";
			}
			Long tokenVersion = JwtValidationService.extractTokenVersion(claims);
			if (tokenVersion == null) {
				return "MISSING_TOKEN_VERSION";
			}
			AccessTokenVersionStore.ValidationStatus status =
					tokenVersionStore.validateTokenVersion(expectedUserId, tokenVersion);
			if (status == AccessTokenVersionStore.ValidationStatus.UNAVAILABLE) {
				log.warn("Fail-closed STOMP revocation: Valkey token-version store unavailable");
				return "REVOCATION_STORE_UNAVAILABLE";
			}
			if (status != AccessTokenVersionStore.ValidationStatus.VALID) {
				return "TOKEN_REVOKED";
			}
			return null;
		} catch (JwtValidationService.ExpiredTokenException ex) {
			return "TOKEN_EXPIRED";
		} catch (JwtException | IllegalArgumentException ex) {
			return "INVALID_TOKEN";
		} catch (RuntimeException ex) {
			log.warn("Fail-closed STOMP revocation during JWT revalidation ({})", ex.getClass().getSimpleName());
			return "JWT_REVALIDATION_ERROR";
		}
	}

	private String validateMembership(UUID groupId, UUID userId, String token) {
		try {
			boolean isMember = groupMembershipClient.isGroupMember(groupId, userId, BEARER_PREFIX + token);
			return isMember ? null : "NOT_A_GROUP_MEMBER";
		} catch (GroupMembershipUnavailableException ex) {
			log.warn("Fail-closed STOMP revocation: Group Service unavailable for group={}", groupId);
			return "GROUP_SERVICE_UNAVAILABLE";
		} catch (InsufficientAuthenticationException ex) {
			return "GROUP_AUTH_REJECTED";
		} catch (RuntimeException ex) {
			log.warn("Fail-closed STOMP revocation during membership check ({})", ex.getClass().getSimpleName());
			return "MEMBERSHIP_CHECK_ERROR";
		}
	}
}
