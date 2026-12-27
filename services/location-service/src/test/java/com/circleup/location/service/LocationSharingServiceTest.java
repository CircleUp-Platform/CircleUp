package com.circleup.location.service;

import com.circleup.location.client.GroupMembershipClient;
import com.circleup.location.client.GroupMembershipUnavailableException;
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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LocationSharingServiceTest {

	private static final Instant NOW = Instant.parse("2026-12-23T06:00:00Z");

	private LocationShareSessionRepository repository;
	private GroupMembershipClient groupMembershipClient;
	private EphemeralLocationStore ephemeralLocationStore;
	private LocationBroadcastPublisher broadcastPublisher;
	private LocationSharingService service;

	private UUID groupId;
	private UUID userId;

	@BeforeEach
	void setUp() {
		repository = mock(LocationShareSessionRepository.class);
		groupMembershipClient = mock(GroupMembershipClient.class);
		ephemeralLocationStore = mock(EphemeralLocationStore.class);
		broadcastPublisher = mock(LocationBroadcastPublisher.class);

		LocationProperties properties = new LocationProperties();
		properties.setDefaultDuration(Duration.ofMinutes(60));
		properties.setMinDuration(Duration.ofMinutes(5));
		properties.setMaxDuration(Duration.ofHours(8));
		properties.setMaxAccuracyMeters(5000.0);
		properties.setMinUpdateInterval(Duration.ofSeconds(2));

		service = new LocationSharingService(
				repository,
				groupMembershipClient,
				ephemeralLocationStore,
				broadcastPublisher,
				properties,
				Clock.fixed(NOW, ZoneOffset.UTC)
		);
		groupId = UUID.randomUUID();
		userId = UUID.randomUUID();
		when(groupMembershipClient.isGroupMember(groupId, userId)).thenReturn(true);
		when(repository.save(any(LocationShareSession.class))).thenAnswer(inv -> inv.getArgument(0));
	}

	@Test
	void startsNewSessionAndRenewsActiveSession() {
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.empty());

		LocationShareSessionResponse started = service.startOrRenewSession(groupId, userId, 30);
		assertEquals(ShareSessionStatus.ACTIVE, started.status());
		assertEquals(NOW.plus(Duration.ofMinutes(30)), started.expiresAt());

		LocationShareSession existing = new LocationShareSession(
				started.sessionId(), groupId, userId, NOW.minusSeconds(60), NOW.plus(Duration.ofMinutes(10))
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(existing));

		LocationShareSessionResponse renewed = service.startOrRenewSession(groupId, userId, 90);
		assertEquals(existing.getId(), renewed.sessionId());
		assertEquals(NOW.plus(Duration.ofMinutes(90)), renewed.expiresAt());
	}

	@Test
	void rejectsInvalidDurationAndNonMembersAndUnavailableGroupService() {
		assertThrows(LocationValidationException.class, () -> service.startOrRenewSession(groupId, userId, 1));
		assertThrows(LocationValidationException.class, () -> service.startOrRenewSession(groupId, userId, 600));

		when(groupMembershipClient.isGroupMember(groupId, userId)).thenReturn(false);
		assertThrows(LocationAccessDeniedException.class, () -> service.startOrRenewSession(groupId, userId, 30));
		assertThrows(LocationAccessDeniedException.class, () -> service.getGroupLiveLocations(groupId, userId));

		when(groupMembershipClient.isGroupMember(groupId, userId))
				.thenThrow(new GroupMembershipUnavailableException("down"));
		assertThrows(GroupMembershipUnavailableException.class, () -> service.stopSession(groupId, userId));
	}

	@Test
	void stopsActiveSessionDeletesRedisCoordinateAndBroadcastsStoppedEvent() {
		LocationShareSession active = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(120), NOW.plusSeconds(1200)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(active));

		LocationShareSessionResponse response = service.stopSession(groupId, userId);

		assertEquals(ShareSessionStatus.STOPPED, response.status());
		verify(ephemeralLocationStore).deleteCoordinate(groupId, userId);
		ArgumentCaptor<LocationBroadcastEvent> captor = ArgumentCaptor.forClass(LocationBroadcastEvent.class);
		verify(broadcastPublisher).publish(captor.capture());
		assertEquals(LocationBroadcastEvent.TYPE_STOPPED, captor.getValue().eventType());
	}

	@Test
	void validatesCoordinatesEnforcesRateLimitAndStoresOnlyInRedisWithTtl() {
		LocationShareSession active = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(60), NOW.plusSeconds(600)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(active));

		assertThrows(LocationValidationException.class,
				() -> service.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(95.0, 76.9, 10.0)));
		assertThrows(LocationValidationException.class,
				() -> service.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(11.0, 185.0, 10.0)));
		assertThrows(LocationValidationException.class,
				() -> service.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(11.0, 76.9, -1.0)));

		when(ephemeralLocationStore.getCoordinate(groupId, userId))
				.thenReturn(Optional.of(new LiveCoordinate(11.0, 76.9, 10.0, NOW.minusMillis(500))));
		assertThrows(LocationRateLimitException.class,
				() -> service.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(11.01, 76.95, 10.0)));

		when(ephemeralLocationStore.getCoordinate(groupId, userId)).thenReturn(Optional.empty());
		LiveMemberLocationResponse updated = service.updateCoordinate(
				groupId, userId, new UpdateCoordinateRequest(11.0168, 76.9558, 12.5)
		);

		assertEquals(11.0168, updated.latitude());
		verify(ephemeralLocationStore).saveCoordinate(
				eq(groupId), eq(userId), any(LiveCoordinate.class), eq(Duration.ofSeconds(600))
		);
		verify(broadcastPublisher).publish(any(LocationBroadcastEvent.class));
	}

	@Test
	void expiresOverdueSessionOnCoordinateUpdateAndCleansRedis() {
		LocationShareSession expired = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(600), NOW.minusSeconds(10)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(expired));

		assertThrows(LocationSessionNotFoundException.class,
				() -> service.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(11.0, 76.9, 5.0)));

		assertEquals(ShareSessionStatus.EXPIRED, expired.getStatus());
		verify(ephemeralLocationStore).deleteCoordinate(groupId, userId);
		verify(ephemeralLocationStore, never()).saveCoordinate(any(), any(), any(), any());
		ArgumentCaptor<LocationBroadcastEvent> captor = ArgumentCaptor.forClass(LocationBroadcastEvent.class);
		verify(broadcastPublisher).publish(captor.capture());
		assertEquals(LocationBroadcastEvent.TYPE_EXPIRED, captor.getValue().eventType());
	}

	@Test
	void returnsOnlyActiveGroupMembersWithLiveCoordinates() {
		UUID memberWithCoord = UUID.randomUUID();
		UUID memberWithoutCoord = UUID.randomUUID();
		LocationShareSession s1 = new LocationShareSession(
				UUID.randomUUID(), groupId, memberWithCoord, NOW.minusSeconds(60), NOW.plusSeconds(600)
		);
		LocationShareSession s2 = new LocationShareSession(
				UUID.randomUUID(), groupId, memberWithoutCoord, NOW.minusSeconds(30), NOW.plusSeconds(600)
		);
		when(repository.findByGroupIdAndStatusAndExpiresAtAfterOrderByStartedAtAsc(
				groupId, ShareSessionStatus.ACTIVE, NOW
		)).thenReturn(List.of(s1, s2));
		when(ephemeralLocationStore.getCoordinate(groupId, memberWithCoord))
				.thenReturn(Optional.of(new LiveCoordinate(11.0, 76.9, 8.0, NOW.minusSeconds(5))));
		when(ephemeralLocationStore.getCoordinate(groupId, memberWithoutCoord))
				.thenReturn(Optional.empty());

		GroupLiveLocationsResponse response = service.getGroupLiveLocations(groupId, userId);
		assertEquals(1, response.activeMembers().size());
		assertEquals(memberWithCoord, response.activeMembers().getFirst().userId());
	}
}
