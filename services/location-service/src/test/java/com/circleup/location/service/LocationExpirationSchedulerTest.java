package com.circleup.location.service;

import com.circleup.location.config.LocationProperties;
import com.circleup.location.dto.LocationBroadcastEvent;
import com.circleup.location.entity.LocationShareSession;
import com.circleup.location.repository.LocationShareSessionRepository;
import com.circleup.location.storage.EphemeralLocationStore;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageRequest;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class LocationExpirationSchedulerTest {

	private static final Instant NOW = Instant.parse("2026-12-23T06:00:00Z");

	@Test
	void doesNothingWhenCleanupDisabled() {
		LocationShareSessionRepository repo = mock(LocationShareSessionRepository.class);
		EphemeralLocationStore store = mock(EphemeralLocationStore.class);
		LocationBroadcastPublisher publisher = mock(LocationBroadcastPublisher.class);
		LocationProperties props = new LocationProperties();
		props.getCleanup().setEnabled(false);

		LocationExpirationScheduler scheduler = new LocationExpirationScheduler(
				repo, store, publisher, props, Clock.fixed(NOW, ZoneOffset.UTC)
		);

		assertEquals(0, scheduler.expireOverdueSessions());
		verifyNoInteractions(repo, store, publisher);
	}

	@Test
	void expiresOnlySessionsWonAtomicallyAndDeletesRedisCoordinates() {
		LocationShareSessionRepository repo = mock(LocationShareSessionRepository.class);
		EphemeralLocationStore store = mock(EphemeralLocationStore.class);
		LocationBroadcastPublisher publisher = mock(LocationBroadcastPublisher.class);
		LocationProperties props = new LocationProperties();
		props.getCleanup().setEnabled(true);
		props.getCleanup().setBatchSize(50);

		LocationShareSession won = new LocationShareSession(
				UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), NOW.minusSeconds(600), NOW.minusSeconds(10)
		);
		LocationShareSession lostRace = new LocationShareSession(
				UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), NOW.minusSeconds(600), NOW.minusSeconds(5)
		);
		when(repo.findExpiredActiveSessions(NOW, PageRequest.of(0, 50))).thenReturn(List.of(won, lostRace));
		when(repo.markExpiredIfActive(won.getId(), NOW)).thenReturn(1);
		when(repo.markExpiredIfActive(lostRace.getId(), NOW)).thenReturn(0);

		LocationExpirationScheduler scheduler = new LocationExpirationScheduler(
				repo, store, publisher, props, Clock.fixed(NOW, ZoneOffset.UTC)
		);

		assertEquals(1, scheduler.expireOverdueSessions());
		verify(store).deleteCoordinate(won.getGroupId(), won.getUserId());
		verify(store, never()).deleteCoordinate(lostRace.getGroupId(), lostRace.getUserId());
		verify(publisher).publish(any(LocationBroadcastEvent.class));
	}
}
