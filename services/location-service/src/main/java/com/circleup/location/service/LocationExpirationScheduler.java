package com.circleup.location.service;

import com.circleup.location.config.LocationProperties;
import com.circleup.location.dto.LocationBroadcastEvent;
import com.circleup.location.entity.LocationShareSession;
import com.circleup.location.repository.LocationShareSessionRepository;
import com.circleup.location.storage.EphemeralLocationStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Objects;

/**
 * Periodically expires overdue location sharing sessions, removes their ephemeral Redis coordinates,
 * and broadcasts SESSION_EXPIRED events so group maps clear stale markers immediately.
 */
@Service
public class LocationExpirationScheduler {

	private static final Logger log = LoggerFactory.getLogger(LocationExpirationScheduler.class);

	private final LocationShareSessionRepository repository;
	private final EphemeralLocationStore ephemeralLocationStore;
	private final LocationBroadcastPublisher broadcastPublisher;
	private final LocationProperties properties;
	private final Clock clock;

	@Autowired
	public LocationExpirationScheduler(
			LocationShareSessionRepository repository,
			EphemeralLocationStore ephemeralLocationStore,
			LocationBroadcastPublisher broadcastPublisher,
			LocationProperties properties
	) {
		this(repository, ephemeralLocationStore, broadcastPublisher, properties, Clock.systemUTC());
	}

	public LocationExpirationScheduler(
			LocationShareSessionRepository repository,
			EphemeralLocationStore ephemeralLocationStore,
			LocationBroadcastPublisher broadcastPublisher,
			LocationProperties properties,
			Clock clock
	) {
		this.repository = Objects.requireNonNull(repository, "repository must not be null");
		this.ephemeralLocationStore = Objects.requireNonNull(ephemeralLocationStore, "ephemeralLocationStore must not be null");
		this.broadcastPublisher = Objects.requireNonNull(broadcastPublisher, "broadcastPublisher must not be null");
		this.properties = Objects.requireNonNull(properties, "properties must not be null");
		this.clock = Objects.requireNonNull(clock, "clock must not be null");
	}

	@Scheduled(fixedDelayString = "${circleup.location.cleanup.interval:60000}")
	@Transactional
	public int expireOverdueSessions() {
		if (!properties.getCleanup().isEnabled()) {
			return 0;
		}

		Instant now = clock.instant();
		int batchSize = Math.max(1, properties.getCleanup().getBatchSize());
		List<LocationShareSession> candidates = repository.findExpiredActiveSessions(now, PageRequest.of(0, batchSize));
		int expiredCount = 0;

		for (LocationShareSession candidate : candidates) {
			int updated = repository.markExpiredIfActive(candidate.getId(), now);
			if (updated == 1) {
				expiredCount++;
				try {
					ephemeralLocationStore.deleteCoordinate(candidate.getGroupId(), candidate.getUserId());
				} catch (RuntimeException ex) {
					log.warn("Failed to delete expired Redis coordinate for session {} ({})",
							candidate.getId(), ex.getClass().getSimpleName());
				}
				broadcastPublisher.publish(new LocationBroadcastEvent(
						LocationBroadcastEvent.TYPE_EXPIRED,
						candidate.getGroupId(),
						candidate.getUserId(),
						null,
						null,
						null,
						now,
						candidate.getExpiresAt()
				));
			}
		}

		return expiredCount;
	}
}
