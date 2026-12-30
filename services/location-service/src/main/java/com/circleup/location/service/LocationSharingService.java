package com.circleup.location.service;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import com.circleup.location.client.GroupMembershipClient;
import com.circleup.location.client.NotificationEventPublisher;
import com.circleup.location.config.LocationProperties;
import com.circleup.location.dto.GroupLiveLocationsResponse;
import com.circleup.location.dto.LiveMemberLocationResponse;
import com.circleup.location.dto.LocationBroadcastEvent;
import com.circleup.location.dto.LocationShareSessionResponse;
import com.circleup.location.dto.UpdateCoordinateRequest;
import com.circleup.location.entity.LocationShareSession;
import com.circleup.location.entity.ShareSessionStatus;
import com.circleup.location.exception.LocationAccessDeniedException;
import com.circleup.location.exception.LocationRateLimitException;
import com.circleup.location.exception.LocationSessionNotFoundException;
import com.circleup.location.exception.LocationValidationException;
import com.circleup.location.repository.LocationShareSessionRepository;
import com.circleup.location.storage.EphemeralLocationStore;
import com.circleup.location.storage.LiveCoordinate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;

@Service
public class LocationSharingService {

	private static final Logger log = LoggerFactory.getLogger(LocationSharingService.class);

	private final LocationShareSessionRepository repository;
	private final GroupMembershipClient groupMembershipClient;
	private final EphemeralLocationStore ephemeralLocationStore;
	private final LocationBroadcastPublisher broadcastPublisher;
	private final LocationProperties properties;
	private final Clock clock;
	private final TransactionTemplate transactionTemplate;
	private final NotificationEventPublisher notificationPublisher;
	private final AtomicLong eventSequence = new AtomicLong(0);
	private final ConcurrentHashMap<SessionKey, PublishState> publishStates = new ConcurrentHashMap<>();

	@Autowired
	public LocationSharingService(
			LocationShareSessionRepository repository,
			GroupMembershipClient groupMembershipClient,
			EphemeralLocationStore ephemeralLocationStore,
			LocationBroadcastPublisher broadcastPublisher,
			LocationProperties properties,
			PlatformTransactionManager transactionManager,
			NotificationEventPublisher notificationPublisher
	) {
		this(
				repository,
				groupMembershipClient,
				ephemeralLocationStore,
				broadcastPublisher,
				properties,
				Clock.systemUTC(),
				new TransactionTemplate(Objects.requireNonNull(transactionManager, "transactionManager must not be null")),
				notificationPublisher
		);
	}

	public LocationSharingService(
			LocationShareSessionRepository repository,
			GroupMembershipClient groupMembershipClient,
			EphemeralLocationStore ephemeralLocationStore,
			LocationBroadcastPublisher broadcastPublisher,
			LocationProperties properties,
			Clock clock
	) {
		this(repository, groupMembershipClient, ephemeralLocationStore, broadcastPublisher, properties, clock, (TransactionTemplate) null, null);
	}

	public LocationSharingService(
			LocationShareSessionRepository repository,
			GroupMembershipClient groupMembershipClient,
			EphemeralLocationStore ephemeralLocationStore,
			LocationBroadcastPublisher broadcastPublisher,
			LocationProperties properties,
			Clock clock,
			PlatformTransactionManager transactionManager
	) {
		this(
				repository,
				groupMembershipClient,
				ephemeralLocationStore,
				broadcastPublisher,
				properties,
				clock,
				transactionManager != null ? new TransactionTemplate(transactionManager) : null,
				null
		);
	}

	public LocationSharingService(
			LocationShareSessionRepository repository,
			GroupMembershipClient groupMembershipClient,
			EphemeralLocationStore ephemeralLocationStore,
			LocationBroadcastPublisher broadcastPublisher,
			LocationProperties properties,
			Clock clock,
			NotificationEventPublisher notificationPublisher
	) {
		this(repository, groupMembershipClient, ephemeralLocationStore, broadcastPublisher, properties, clock, (TransactionTemplate) null, notificationPublisher);
	}

	private LocationSharingService(
			LocationShareSessionRepository repository,
			GroupMembershipClient groupMembershipClient,
			EphemeralLocationStore ephemeralLocationStore,
			LocationBroadcastPublisher broadcastPublisher,
			LocationProperties properties,
			Clock clock,
			TransactionTemplate transactionTemplate,
			NotificationEventPublisher notificationPublisher
	) {
		this.repository = Objects.requireNonNull(repository, "repository must not be null");
		this.groupMembershipClient = Objects.requireNonNull(groupMembershipClient, "groupMembershipClient must not be null");
		this.ephemeralLocationStore = Objects.requireNonNull(ephemeralLocationStore, "ephemeralLocationStore must not be null");
		this.broadcastPublisher = Objects.requireNonNull(broadcastPublisher, "broadcastPublisher must not be null");
		this.properties = Objects.requireNonNull(properties, "properties must not be null");
		this.clock = Objects.requireNonNull(clock, "clock must not be null");
		this.transactionTemplate = transactionTemplate;
		this.notificationPublisher = notificationPublisher;
	}

	public LocationShareSessionResponse startOrRenewSession(UUID groupId, UUID userId, Integer durationMinutes) {
		requireGroupMember(groupId, userId);
		Duration duration = resolveAndValidateDuration(durationMinutes);

		StartOutcome outcome = executeInTransaction(() -> {
			Instant now = clock.instant();
			Instant newExpiresAt = now.plus(duration);
			LocationBroadcastEvent expiredEvent = null;
			UUID expiredSessionId = null;
			long expiredSeq = 0L;

			Optional<LocationShareSession> existingOpt = repository.findActiveForUpdate(groupId, userId);
			if (existingOpt.isPresent()) {
				LocationShareSession existing = existingOpt.get();
				if (existing.getExpiresAt().isAfter(now)) {
					existing.renew(newExpiresAt);
					LocationShareSession renewed = repository.save(existing);
					markSessionActiveWithRollback(groupId, userId, renewed.getId());
					return new StartOutcome(toResponse(renewed), null, null, 0L, null);
				}
				existing.expire(now);
				repository.saveAndFlush(existing);
				ephemeralLocationStore.deleteCoordinate(groupId, userId);
				expiredSessionId = existing.getId();
				expiredSeq = markTerminalPendingWithRollback(groupId, userId, expiredSessionId);
				expiredEvent = lifecycleEvent(
						LocationBroadcastEvent.TYPE_EXPIRED, groupId, userId, now, existing.getExpiresAt()
				);
			}

			LocationShareSession created = new LocationShareSession(
					UUID.randomUUID(), groupId, userId, now, newExpiresAt
			);
			LocationShareSession saved = repository.save(created);
			markSessionActiveWithRollback(groupId, userId, saved.getId());
			return new StartOutcome(toResponse(saved), expiredEvent, expiredSessionId, expiredSeq, saved);
		});

		if (outcome.expiredEvent() != null) {
			publishTerminalEvent(outcome.expiredEvent(), outcome.expiredSessionId(), outcome.expiredSequence(), true);
		}
		if (outcome.createdSession() != null) {
			publishLocationNotification(
					NotificationType.LOCATION_SHARING_STARTED,
					"Location sharing started",
					"A group member started sharing their live location.",
					outcome.createdSession(),
					userId
			);
		}
		return outcome.response();
	}

	public LocationShareSessionResponse stopSession(UUID groupId, UUID userId) {
		requireGroupMember(groupId, userId);

		StopOutcome outcome = executeInTransaction(() -> {
			Instant now = clock.instant();
			LocationShareSession active = repository.findActiveForUpdate(groupId, userId)
					.orElseThrow(() -> new LocationSessionNotFoundException(
							"No active location sharing session found for user in group " + groupId
					));

			active.stop(now);
			LocationShareSession saved = repository.save(active);
			ephemeralLocationStore.deleteCoordinate(groupId, userId);
			long stoppedSeq = markTerminalPendingWithRollback(groupId, userId, saved.getId());
			LocationBroadcastEvent stoppedEvent = lifecycleEvent(
					LocationBroadcastEvent.TYPE_STOPPED, groupId, userId, now, saved.getExpiresAt()
			);
			return new StopOutcome(toResponse(saved), stoppedEvent, saved.getId(), stoppedSeq, saved);
		});

		publishTerminalEvent(outcome.event(), outcome.sessionId(), outcome.sequence(), true);
		publishLocationNotification(
				NotificationType.LOCATION_SHARING_STOPPED,
				"Location sharing stopped",
				"A group member stopped sharing their live location.",
				outcome.stoppedSession(),
				userId
		);
		return outcome.response();
	}

	@Transactional(readOnly = true)
	public LocationShareSessionResponse getMyActiveSession(UUID groupId, UUID userId) {
		requireGroupMember(groupId, userId);
		Instant now = clock.instant();

		LocationShareSession session = repository.findByGroupIdAndUserIdAndStatus(
				groupId, userId, ShareSessionStatus.ACTIVE
		).filter(s -> s.getExpiresAt().isAfter(now))
				.orElseThrow(() -> new LocationSessionNotFoundException(
						"No active location sharing session found for user in group " + groupId
				));

		return toResponse(session);
	}

	public LiveMemberLocationResponse updateCoordinate(UUID groupId, UUID userId, UpdateCoordinateRequest request) {
		// Validate payload and verify group membership outside any DB transaction
		// so external HTTP/gRPC latency never holds a HikariCP connection.
		validateCoordinates(request);
		requireGroupMember(groupId, userId);

		UpdateOutcome outcome = executeInTransaction(() -> {
			Instant now = clock.instant();

			LocationShareSession session = repository.findActiveForUpdate(groupId, userId)
					.orElseThrow(() -> new LocationSessionNotFoundException(
							"Start an active location sharing session before publishing coordinates."
					));

			if (!session.getExpiresAt().isAfter(now)) {
				session.expire(now);
				repository.save(session);
				ephemeralLocationStore.deleteCoordinate(groupId, userId);
				long expiredSeq = markTerminalPendingWithRollback(groupId, userId, session.getId());
				LocationBroadcastEvent expiredEvent = lifecycleEvent(
						LocationBroadcastEvent.TYPE_EXPIRED, groupId, userId, now, session.getExpiresAt()
				);
				// Return expiration outcome so the DB transition commits BEFORE publishing and throwing 404.
				return new UpdateOutcome(null, expiredEvent, session.getId(), expiredSeq, true);
			}

			Optional<LiveCoordinate> previous = ephemeralLocationStore.getCoordinate(groupId, userId);
			if (previous.isPresent()) {
				Duration elapsed = Duration.between(previous.get().updatedAt(), now);
				if (elapsed.compareTo(properties.getMinUpdateInterval()) < 0) {
					throw new LocationRateLimitException(
							"Location updates are too frequent. Please wait at least "
									+ properties.getMinUpdateInterval().toSeconds() + " seconds."
					);
				}
			}

			Duration remainingTtl = Duration.between(now, session.getExpiresAt());
			LiveCoordinate coordinate = new LiveCoordinate(
					request.latitude(),
					request.longitude(),
					request.accuracyMeters(),
					now
			);
			ephemeralLocationStore.saveCoordinate(groupId, userId, coordinate, remainingTtl);
			long updateSeq = beginPendingUpdate(groupId, userId, session.getId());

			LocationBroadcastEvent updatedEvent = new LocationBroadcastEvent(
					LocationBroadcastEvent.TYPE_UPDATED,
					groupId,
					userId,
					coordinate.latitude(),
					coordinate.longitude(),
					coordinate.accuracyMeters(),
					now,
					session.getExpiresAt()
			);

			LiveMemberLocationResponse response = new LiveMemberLocationResponse(
					groupId,
					userId,
					coordinate.latitude(),
					coordinate.longitude(),
					coordinate.accuracyMeters(),
					coordinate.updatedAt(),
					session.getExpiresAt()
			);

			return new UpdateOutcome(response, updatedEvent, session.getId(), updateSeq, false);
		});

		if (outcome.expired()) {
			publishTerminalEvent(outcome.event(), outcome.sessionId(), outcome.sequence(), true);
			throw new LocationSessionNotFoundException("Your location sharing session has expired.");
		}

		publishUpdateIfNotSuperseded(outcome.event(), outcome.sessionId(), outcome.sequence());

		return outcome.response();
	}

	private void markSessionActiveWithRollback(UUID groupId, UUID userId, UUID sessionId) {
		SessionKey key = new SessionKey(groupId, userId);
		final PublishStateSnapshot[] snapshotHolder = new PublishStateSnapshot[1];
		final boolean[] existedHolder = new boolean[1];
		publishStates.compute(key, (ignored, existing) -> {
			existedHolder[0] = existing != null;
			PublishState state = existing != null ? existing : new PublishState();
			snapshotHolder[0] = state.snapshot();
			if (!Objects.equals(state.activeSessionId, sessionId)) {
				state.activeSessionId = sessionId;
				state.lastPublishedSequence = 0;
				state.lastTerminalSequence = 0;
			}
			state.hasActiveSession = true;
			return state;
		});
		registerRollbackRestore(key, existedHolder[0], snapshotHolder[0], false);
	}

	private long beginPendingUpdate(UUID groupId, UUID userId, UUID sessionId) {
		SessionKey key = new SessionKey(groupId, userId);
		final long[] seqHolder = new long[1];
		final PublishStateSnapshot[] snapshotHolder = new PublishStateSnapshot[1];
		final boolean[] existedHolder = new boolean[1];
		publishStates.compute(key, (ignored, existing) -> {
			existedHolder[0] = existing != null;
			PublishState state = existing != null ? existing : new PublishState();
			snapshotHolder[0] = state.snapshot();
			if (state.activeSessionId == null && !state.hasActiveSession) {
				state.activeSessionId = sessionId;
			}
			state.pendingCount++;
			seqHolder[0] = eventSequence.incrementAndGet();
			return state;
		});
		registerRollbackRestore(key, existedHolder[0], snapshotHolder[0], true);
		return seqHolder[0];
	}

	private long markTerminalPendingWithRollback(UUID groupId, UUID userId, UUID sessionId) {
		SessionKey key = new SessionKey(groupId, userId);
		final long[] seqHolder = new long[1];
		final PublishStateSnapshot[] snapshotHolder = new PublishStateSnapshot[1];
		final boolean[] existedHolder = new boolean[1];
		publishStates.compute(key, (ignored, existing) -> {
			existedHolder[0] = existing != null;
			PublishState state = existing != null ? existing : new PublishState();
			snapshotHolder[0] = state.snapshot();
			long seq = eventSequence.incrementAndGet();
			if (state.activeSessionId == null || Objects.equals(state.activeSessionId, sessionId)) {
				state.activeSessionId = sessionId;
				state.lastTerminalSequence = Math.max(state.lastTerminalSequence, seq);
				state.hasActiveSession = false;
			}
			state.pendingCount++;
			seqHolder[0] = seq;
			return state;
		});
		registerRollbackRestore(key, existedHolder[0], snapshotHolder[0], true);
		return seqHolder[0];
	}

	private void registerRollbackRestore(
			SessionKey key,
			boolean existedBefore,
			PublishStateSnapshot snapshot,
			boolean decrementsPending
	) {
		if (!TransactionSynchronizationManager.isSynchronizationActive()) {
			return;
		}
		TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
			@Override
			public void afterCompletion(int status) {
				if (status == STATUS_COMMITTED) {
					return;
				}
				publishStates.computeIfPresent(key, (ignored, state) -> {
					if (decrementsPending) {
						state.pendingCount = Math.max(0, state.pendingCount - 1);
					}
					if (!existedBefore && state.pendingCount == 0) {
						return null;
					}
					state.restore(snapshot);
					return (state.pendingCount == 0 && !state.hasActiveSession) ? null : state;
				});
			}
		});
	}

	private void publishTerminalEvent(
			LocationBroadcastEvent event,
			UUID sessionId,
			long terminalSeq,
			boolean alreadyCountedPending
	) {
		SessionKey key = new SessionKey(event.groupId(), event.userId());
		PublishState state = alreadyCountedPending
				? publishStates.get(key)
				: publishStates.compute(key, (ignored, existing) -> {
					PublishState s = existing != null ? existing : new PublishState();
					s.pendingCount++;
					return s;
				});
		try {
			if (state == null) {
				return;
			}
			synchronized (state) {
				if (state.activeSessionId != null && !Objects.equals(state.activeSessionId, sessionId)) {
					log.debug(
							"Suppressed stale terminal event {} for superseded session {} (active={})",
							event.eventType(),
							sessionId,
							state.activeSessionId
					);
					return;
				}
				state.lastTerminalSequence = Math.max(state.lastTerminalSequence, terminalSeq);
				state.lastPublishedSequence = Math.max(state.lastPublishedSequence, terminalSeq);
				publishSafely(event);
			}
		} finally {
			releasePendingState(key);
		}
	}

	private void publishUpdateIfNotSuperseded(LocationBroadcastEvent event, UUID sessionId, long updateSequence) {
		SessionKey key = new SessionKey(event.groupId(), event.userId());
		PublishState state = publishStates.get(key);
		try {
			if (state == null) {
				return;
			}
			synchronized (state) {
				if (state.activeSessionId != null && !Objects.equals(state.activeSessionId, sessionId)) {
					log.debug(
							"Suppressed stale LOCATION_UPDATED for superseded session {} (active={})",
							sessionId,
							state.activeSessionId
					);
					return;
				}
				if (updateSequence <= state.lastTerminalSequence) {
					log.debug(
							"Suppressed stale LOCATION_UPDATED (seq={}) after terminal event (seq={}) for group {}",
							updateSequence,
							state.lastTerminalSequence,
							event.groupId()
					);
					return;
				}
				if (updateSequence <= state.lastPublishedSequence) {
					log.debug(
							"Suppressed out-of-order LOCATION_UPDATED (seq={}) behind published seq={} for group {}",
							updateSequence,
							state.lastPublishedSequence,
							event.groupId()
					);
					return;
				}
				state.lastPublishedSequence = updateSequence;
				publishSafely(event);
			}
		} finally {
			releasePendingState(key);
		}
	}

	private void releasePendingState(SessionKey key) {
		publishStates.computeIfPresent(key, (ignored, state) -> {
			state.pendingCount = Math.max(0, state.pendingCount - 1);
			// Only evict when session is no longer active AND zero callbacks remain in flight.
			return (state.pendingCount == 0 && !state.hasActiveSession) ? null : state;
		});
	}

	int publishStateCount() {
		return publishStates.size();
	}

	private void publishSafely(LocationBroadcastEvent event) {
		try {
			broadcastPublisher.publish(event);
		} catch (RuntimeException ex) {
			log.warn(
					"Failed to publish post-commit location event {} for group {} ({})",
					event.eventType(),
					event.groupId(),
					ex.getClass().getSimpleName()
			);
		}
	}

	private <T> T executeInTransaction(Supplier<T> action) {
		if (transactionTemplate == null) {
			return action.get();
		}
		return transactionTemplate.execute(status -> action.get());
	}

	private record SessionKey(UUID groupId, UUID userId) {
	}

	private record PublishStateSnapshot(
			UUID activeSessionId,
			long lastPublishedSequence,
			long lastTerminalSequence,
			boolean hasActiveSession
	) {
	}

	/**
	 * Per-(groupId, userId) in-JVM publish ordering state, scoped by {@code activeSessionId}
	 * so stale terminal/update events from an older session cannot corrupt a restarted session.
	 * NOTE: AtomicLong and ConcurrentHashMap guarantee event ordering only within a single JVM instance.
	 * Multi-replica horizontal scaling requires distributed sequencing (e.g., Valkey or a broker relay).
	 */
	private static final class PublishState {
		private UUID activeSessionId;
		private long lastPublishedSequence;
		private long lastTerminalSequence;
		private boolean hasActiveSession;
		private int pendingCount;

		private PublishStateSnapshot snapshot() {
			return new PublishStateSnapshot(activeSessionId, lastPublishedSequence, lastTerminalSequence, hasActiveSession);
		}

		private void restore(PublishStateSnapshot snapshot) {
			this.activeSessionId = snapshot.activeSessionId();
			this.lastPublishedSequence = snapshot.lastPublishedSequence();
			this.lastTerminalSequence = snapshot.lastTerminalSequence();
			this.hasActiveSession = snapshot.hasActiveSession();
		}
	}

	private record StartOutcome(
			LocationShareSessionResponse response,
			LocationBroadcastEvent expiredEvent,
			UUID expiredSessionId,
			long expiredSequence,
			LocationShareSession createdSession
	) {
	}

	private record StopOutcome(
			LocationShareSessionResponse response,
			LocationBroadcastEvent event,
			UUID sessionId,
			long sequence,
			LocationShareSession stoppedSession
	) {
	}

	private record UpdateOutcome(
			LiveMemberLocationResponse response,
			LocationBroadcastEvent event,
			UUID sessionId,
			long sequence,
			boolean expired
	) {
	}

	@Transactional(readOnly = true)
	public GroupLiveLocationsResponse getGroupLiveLocations(UUID groupId, UUID userId) {
		requireGroupMember(groupId, userId);
		Instant now = clock.instant();

		List<LocationShareSession> activeSessions = repository
				.findByGroupIdAndStatusAndExpiresAtAfterOrderByStartedAtAsc(groupId, ShareSessionStatus.ACTIVE, now);

		List<LiveMemberLocationResponse> members = activeSessions.stream()
				.map(session -> ephemeralLocationStore.getCoordinate(groupId, session.getUserId())
						.map(coord -> new LiveMemberLocationResponse(
								groupId,
								session.getUserId(),
								coord.latitude(),
								coord.longitude(),
								coord.accuracyMeters(),
								coord.updatedAt(),
								session.getExpiresAt()
						)))
				.flatMap(Optional::stream)
				.toList();

		return new GroupLiveLocationsResponse(groupId, members);
	}

	private void requireGroupMember(UUID groupId, UUID userId) {
		if (!groupMembershipClient.isGroupMember(groupId, userId)) {
			throw new LocationAccessDeniedException("You must be a member of this group to access location sharing.");
		}
	}

	private Duration resolveAndValidateDuration(Integer durationMinutes) {
		if (durationMinutes == null) {
			return properties.getDefaultDuration();
		}
		Duration requested = Duration.ofMinutes(durationMinutes);
		if (requested.compareTo(properties.getMinDuration()) < 0
				|| requested.compareTo(properties.getMaxDuration()) > 0) {
			throw new LocationValidationException(
					"durationMinutes must be between "
							+ properties.getMinDuration().toMinutes()
							+ " and "
							+ properties.getMaxDuration().toMinutes()
							+ " minutes."
			);
		}
		return requested;
	}

	private void validateCoordinates(UpdateCoordinateRequest request) {
		if (request == null) {
			throw new LocationValidationException("Coordinate payload is required.");
		}
		Double lat = request.latitude();
		Double lng = request.longitude();
		Double accuracy = request.accuracyMeters();

		if (lat == null || !Double.isFinite(lat) || lat < -90.0 || lat > 90.0) {
			throw new LocationValidationException("latitude must be a finite number between -90.0 and 90.0.");
		}
		if (lng == null || !Double.isFinite(lng) || lng < -180.0 || lng > 180.0) {
			throw new LocationValidationException("longitude must be a finite number between -180.0 and 180.0.");
		}
		if (accuracy == null || !Double.isFinite(accuracy)
				|| accuracy < 0.0 || accuracy > properties.getMaxAccuracyMeters()) {
			throw new LocationValidationException(
					"accuracyMeters must be a finite number between 0.0 and " + properties.getMaxAccuracyMeters() + "."
			);
		}
	}

	private static LocationBroadcastEvent lifecycleEvent(
			String type,
			UUID groupId,
			UUID userId,
			Instant timestamp,
			Instant expiresAt
	) {
		return new LocationBroadcastEvent(type, groupId, userId, null, null, null, timestamp, expiresAt);
	}

	private void publishLocationNotification(
			NotificationType type,
			String title,
			String body,
			LocationShareSession session,
			UUID actorUserId
	) {
		if (notificationPublisher == null) {
			return;
		}
		List<UUID> memberIds = groupMembershipClient.listGroupMemberIds(session.getGroupId());
		if (memberIds == null || memberIds.isEmpty()) {
			return;
		}
		String actorId = actorUserId.toString();
		String sessionId = session.getId().toString();
		String groupId = session.getGroupId().toString();

		for (UUID recipientId : memberIds) {
			if (recipientId == null || actorUserId.equals(recipientId)) {
				continue;
			}
			String recipient = recipientId.toString();
			String dedupKey = type.name() + ":" + sessionId + ":" + recipient;
			notificationPublisher.publishAfterCommit(new NotificationEventPublisher.NotificationPayload(
					recipient,
					actorId,
					type,
					title,
					body,
					NotificationReferenceType.LOCATION,
					sessionId,
					groupId,
					dedupKey
			));
		}
	}

	private static LocationShareSessionResponse toResponse(LocationShareSession session) {
		return new LocationShareSessionResponse(
				session.getId(),
				session.getGroupId(),
				session.getUserId(),
				session.getStatus(),
				session.getStartedAt(),
				session.getExpiresAt(),
				session.getStoppedAt()
		);
	}
}
