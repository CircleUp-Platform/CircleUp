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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

@Service
public class LocationSharingService {

	private final LocationShareSessionRepository repository;
	private final GroupMembershipClient groupMembershipClient;
	private final EphemeralLocationStore ephemeralLocationStore;
	private final LocationBroadcastPublisher broadcastPublisher;
	private final LocationProperties properties;
	private final Clock clock;
	private final NotificationEventPublisher notificationPublisher;

	@Autowired
	public LocationSharingService(
			LocationShareSessionRepository repository,
			GroupMembershipClient groupMembershipClient,
			EphemeralLocationStore ephemeralLocationStore,
			LocationBroadcastPublisher broadcastPublisher,
			LocationProperties properties,
			NotificationEventPublisher notificationPublisher
	) {
		this(repository, groupMembershipClient, ephemeralLocationStore, broadcastPublisher, properties, Clock.systemUTC(), notificationPublisher);
	}

	public LocationSharingService(
			LocationShareSessionRepository repository,
			GroupMembershipClient groupMembershipClient,
			EphemeralLocationStore ephemeralLocationStore,
			LocationBroadcastPublisher broadcastPublisher,
			LocationProperties properties,
			Clock clock
	) {
		this(repository, groupMembershipClient, ephemeralLocationStore, broadcastPublisher, properties, clock, null);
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
		this.repository = Objects.requireNonNull(repository, "repository must not be null");
		this.groupMembershipClient = Objects.requireNonNull(groupMembershipClient, "groupMembershipClient must not be null");
		this.ephemeralLocationStore = Objects.requireNonNull(ephemeralLocationStore, "ephemeralLocationStore must not be null");
		this.broadcastPublisher = Objects.requireNonNull(broadcastPublisher, "broadcastPublisher must not be null");
		this.properties = Objects.requireNonNull(properties, "properties must not be null");
		this.clock = Objects.requireNonNull(clock, "clock must not be null");
		this.notificationPublisher = notificationPublisher;
	}

	@Transactional
	public LocationShareSessionResponse startOrRenewSession(UUID groupId, UUID userId, Integer durationMinutes) {
		requireGroupMember(groupId, userId);
		Duration duration = resolveAndValidateDuration(durationMinutes);
		Instant now = clock.instant();
		Instant newExpiresAt = now.plus(duration);

		Optional<LocationShareSession> existingOpt = repository.findActiveForUpdate(groupId, userId);
		if (existingOpt.isPresent()) {
			LocationShareSession existing = existingOpt.get();
			if (existing.getExpiresAt().isAfter(now)) {
				existing.renew(newExpiresAt);
				return toResponse(repository.save(existing));
			}
			existing.expire(now);
			repository.saveAndFlush(existing);
			ephemeralLocationStore.deleteCoordinate(groupId, userId);
			broadcastPublisher.publish(lifecycleEvent(
					LocationBroadcastEvent.TYPE_EXPIRED, groupId, userId, now, existing.getExpiresAt()
			));
		}

		LocationShareSession created = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, now, newExpiresAt
		);
		LocationShareSession saved = repository.save(created);
		publishLocationNotification(
				NotificationType.LOCATION_SHARING_STARTED,
				"Location sharing started",
				"A group member started sharing their live location.",
				saved,
				userId
		);
		return toResponse(saved);
	}

	@Transactional
	public LocationShareSessionResponse stopSession(UUID groupId, UUID userId) {
		requireGroupMember(groupId, userId);
		Instant now = clock.instant();

		LocationShareSession active = repository.findActiveForUpdate(groupId, userId)
				.orElseThrow(() -> new LocationSessionNotFoundException(
						"No active location sharing session found for user in group " + groupId
				));

		active.stop(now);
		LocationShareSession saved = repository.save(active);
		ephemeralLocationStore.deleteCoordinate(groupId, userId);
		broadcastPublisher.publish(lifecycleEvent(
				LocationBroadcastEvent.TYPE_STOPPED, groupId, userId, now, saved.getExpiresAt()
		));
		publishLocationNotification(
				NotificationType.LOCATION_SHARING_STOPPED,
				"Location sharing stopped",
				"A group member stopped sharing their live location.",
				saved,
				userId
		);
		return toResponse(saved);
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

	@Transactional
	public LiveMemberLocationResponse updateCoordinate(UUID groupId, UUID userId, UpdateCoordinateRequest request) {
		requireGroupMember(groupId, userId);
		validateCoordinates(request);
		Instant now = clock.instant();

		LocationShareSession session = repository.findActiveForUpdate(groupId, userId)
				.orElseThrow(() -> new LocationSessionNotFoundException(
						"Start an active location sharing session before publishing coordinates."
				));

		if (!session.getExpiresAt().isAfter(now)) {
			session.expire(now);
			repository.save(session);
			ephemeralLocationStore.deleteCoordinate(groupId, userId);
			broadcastPublisher.publish(lifecycleEvent(
					LocationBroadcastEvent.TYPE_EXPIRED, groupId, userId, now, session.getExpiresAt()
			));
			throw new LocationSessionNotFoundException("Your location sharing session has expired.");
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

		broadcastPublisher.publish(new LocationBroadcastEvent(
				LocationBroadcastEvent.TYPE_UPDATED,
				groupId,
				userId,
				coordinate.latitude(),
				coordinate.longitude(),
				coordinate.accuracyMeters(),
				now,
				session.getExpiresAt()
		));

		return new LiveMemberLocationResponse(
				groupId,
				userId,
				coordinate.latitude(),
				coordinate.longitude(),
				coordinate.accuracyMeters(),
				coordinate.updatedAt(),
				session.getExpiresAt()
		);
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
