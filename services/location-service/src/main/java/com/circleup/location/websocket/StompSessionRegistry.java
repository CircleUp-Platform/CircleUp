package com.circleup.location.websocket;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Thread-safe in-memory registry tracking active STOMP WebSocket sessions and their
 * authorized group subscriptions for periodic JWT/token-version and group-membership
 * revalidation. Never logs raw JWTs or sensitive coordinates.
 */
@Component
public class StompSessionRegistry {

	private static final Logger log = LoggerFactory.getLogger(StompSessionRegistry.class);

	private final ConcurrentHashMap<String, SessionEntry> sessionsById = new ConcurrentHashMap<>();
	private final ConcurrentHashMap<String, WebSocketSession> webSocketSessionsById = new ConcurrentHashMap<>();

	public void registerWebSocketSession(WebSocketSession webSocketSession) {
		if (webSocketSession == null || webSocketSession.getId() == null) {
			return;
		}
		webSocketSessionsById.put(webSocketSession.getId(), webSocketSession);
	}

	public void registerConnect(String sessionId, UUID userId, String token, Instant now) {
		if (sessionId == null || userId == null || token == null || token.isBlank()) {
			return;
		}
		sessionsById.put(sessionId, new SessionEntry(sessionId, userId, token, now));
	}

	public void registerSubscribe(String sessionId, String subscriptionId, UUID groupId, Instant now) {
		if (sessionId == null || subscriptionId == null || groupId == null) {
			return;
		}
		SessionEntry entry = sessionsById.get(sessionId);
		if (entry == null || entry.isRevoked()) {
			return;
		}
		entry.addSubscription(subscriptionId, groupId, now);
	}

	public void unregisterSubscription(String sessionId, String subscriptionId) {
		if (sessionId == null || subscriptionId == null) {
			return;
		}
		SessionEntry entry = sessionsById.get(sessionId);
		if (entry != null) {
			entry.removeSubscription(subscriptionId);
		}
	}

	public void revokeGroupSubscription(String sessionId, UUID groupId, String reason) {
		if (sessionId == null || groupId == null) {
			return;
		}
		SessionEntry entry = sessionsById.get(sessionId);
		if (entry == null) {
			return;
		}
		entry.removeGroup(groupId);
		log.info("Revoked STOMP location subscription (sessionId={}, groupId={}, reason={})",
				sessionId, groupId, reason);
		if (entry.subscribedGroupIds().isEmpty()) {
			revokeSession(sessionId, reason);
		}
	}

	public boolean isAuthorizedForGroup(String sessionId, UUID groupId) {
		if (sessionId == null || groupId == null) {
			return false;
		}
		SessionEntry entry = sessionsById.get(sessionId);
		return entry != null && !entry.isRevoked() && entry.isSubscribedToGroup(groupId);
	}

	/**
	 * Idempotently revokes a STOMP session, wipes its cached token and subscriptions,
	 * and closes the underlying WebSocket with POLICY_VIOLATION (1008).
	 */
	public void revokeSession(String sessionId, String reason) {
		if (sessionId == null) {
			return;
		}
		SessionEntry entry = sessionsById.remove(sessionId);
		if (entry != null && entry.markRevoked()) {
			log.info("Revoked STOMP location session (sessionId={}, userId={}, reason={})",
					sessionId, entry.userId(), reason);
		}
		WebSocketSession ws = webSocketSessionsById.remove(sessionId);
		if (ws != null && ws.isOpen()) {
			try {
				ws.close(new CloseStatus(CloseStatus.POLICY_VIOLATION.getCode(), "Session authorization revoked."));
			} catch (IOException ex) {
				log.debug("Failed to close revoked WebSocket session {}", sessionId);
			}
		}
	}

	public void unregisterSession(String sessionId) {
		if (sessionId == null) {
			return;
		}
		SessionEntry entry = sessionsById.remove(sessionId);
		if (entry != null) {
			entry.markRevoked();
		}
		webSocketSessionsById.remove(sessionId);
	}

	public Collection<SessionEntry> activeSessions() {
		return Collections.unmodifiableCollection(sessionsById.values());
	}

	public int activeSessionCount() {
		return sessionsById.size();
	}

	public static final class SessionEntry {
		private final String sessionId;
		private final UUID userId;
		private volatile String token;
		private volatile Instant lastJwtCheckedAt;
		private final ConcurrentHashMap<String, UUID> groupBySubscriptionId = new ConcurrentHashMap<>();
		private final ConcurrentHashMap<UUID, Instant> lastMembershipCheckedAtByGroup = new ConcurrentHashMap<>();
		private final AtomicBoolean revoked = new AtomicBoolean(false);

		SessionEntry(String sessionId, UUID userId, String token, Instant now) {
			this.sessionId = Objects.requireNonNull(sessionId, "sessionId must not be null");
			this.userId = Objects.requireNonNull(userId, "userId must not be null");
			this.token = Objects.requireNonNull(token, "token must not be null");
			this.lastJwtCheckedAt = Objects.requireNonNull(now, "now must not be null");
		}

		public String sessionId() {
			return sessionId;
		}

		public UUID userId() {
			return userId;
		}

		public String token() {
			return token;
		}

		public Instant lastJwtCheckedAt() {
			return lastJwtCheckedAt;
		}

		public void markJwtChecked(Instant now) {
			this.lastJwtCheckedAt = now;
		}

		public boolean isRevoked() {
			return revoked.get();
		}

		boolean markRevoked() {
			boolean changed = revoked.compareAndSet(false, true);
			this.token = null;
			this.groupBySubscriptionId.clear();
			this.lastMembershipCheckedAtByGroup.clear();
			return changed;
		}

		void addSubscription(String subscriptionId, UUID groupId, Instant now) {
			if (revoked.get()) {
				return;
			}
			groupBySubscriptionId.put(subscriptionId, groupId);
			lastMembershipCheckedAtByGroup.put(groupId, now);
		}

		void removeSubscription(String subscriptionId) {
			UUID removedGroup = groupBySubscriptionId.remove(subscriptionId);
			if (removedGroup != null && !groupBySubscriptionId.containsValue(removedGroup)) {
				lastMembershipCheckedAtByGroup.remove(removedGroup);
			}
		}

		void removeGroup(UUID groupId) {
			groupBySubscriptionId.entrySet().removeIf(e -> groupId.equals(e.getValue()));
			lastMembershipCheckedAtByGroup.remove(groupId);
		}

		boolean isSubscribedToGroup(UUID groupId) {
			return !revoked.get() && groupBySubscriptionId.containsValue(groupId);
		}

		public Set<UUID> subscribedGroupIds() {
			return Set.copyOf(groupBySubscriptionId.values());
		}

		public Instant lastMembershipCheckedAt(UUID groupId) {
			return lastMembershipCheckedAtByGroup.getOrDefault(groupId, Instant.EPOCH);
		}

		public void markMembershipChecked(UUID groupId, Instant now) {
			if (!revoked.get()) {
				lastMembershipCheckedAtByGroup.put(groupId, now);
			}
		}

		public Map<String, UUID> subscriptionsSnapshot() {
			return Map.copyOf(groupBySubscriptionId);
		}
	}
}
