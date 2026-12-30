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
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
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

	@Test
	void updateCoordinateChecksMembershipOutsideTxLocksInsideTxAndPublishesAfterCommit() {
		AtomicBoolean membershipInTx = new AtomicBoolean(true);
		AtomicBoolean lockInTx = new AtomicBoolean(false);
		AtomicBoolean redisSaveInTx = new AtomicBoolean(false);
		AtomicBoolean publishInTx = new AtomicBoolean(true);
		AtomicBoolean publishedAfterCommit = new AtomicBoolean(false);
		AtomicInteger begins = new AtomicInteger(0);
		AtomicInteger commits = new AtomicInteger(0);
		AtomicInteger rollbacks = new AtomicInteger(0);

		LocationSharingService txService = createTxService(begins, commits, rollbacks);
		LocationShareSession active = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(60), NOW.plusSeconds(600)
		);

		when(groupMembershipClient.isGroupMember(groupId, userId)).thenAnswer(inv -> {
			membershipInTx.set(TransactionSynchronizationManager.isActualTransactionActive());
			return true;
		});
		when(repository.findActiveForUpdate(groupId, userId)).thenAnswer(inv -> {
			lockInTx.set(TransactionSynchronizationManager.isActualTransactionActive());
			return Optional.of(active);
		});
		when(ephemeralLocationStore.getCoordinate(groupId, userId)).thenReturn(Optional.empty());
		doAnswer(inv -> {
			redisSaveInTx.set(TransactionSynchronizationManager.isActualTransactionActive());
			return null;
		}).when(ephemeralLocationStore).saveCoordinate(eq(groupId), eq(userId), any(LiveCoordinate.class), any());
		doAnswer(inv -> {
			publishInTx.set(TransactionSynchronizationManager.isActualTransactionActive());
			publishedAfterCommit.set(commits.get() == 1);
			return null;
		}).when(broadcastPublisher).publish(any(LocationBroadcastEvent.class));

		LiveMemberLocationResponse updated = txService.updateCoordinate(
				groupId, userId, new UpdateCoordinateRequest(11.0168, 76.9558, 12.5)
		);

		assertEquals(11.0168, updated.latitude());
		assertFalse(membershipInTx.get(), "Group membership check must run outside DB transaction");
		assertTrue(lockInTx.get(), "findActiveForUpdate must run inside DB transaction");
		assertTrue(redisSaveInTx.get(), "Valkey save must remain inside row-locked transaction");
		assertFalse(publishInTx.get(), "STOMP publish must run after DB transaction commit");
		assertTrue(publishedAfterCommit.get(), "STOMP publish must execute only after commit completes");
		assertEquals(1, begins.get());
		assertEquals(1, commits.get());
		assertEquals(0, rollbacks.get());
	}

	@Test
	void updateCoordinateValidatesAndChecksMembershipWithoutOpeningTransaction() {
		AtomicInteger begins = new AtomicInteger(0);
		AtomicInteger commits = new AtomicInteger(0);
		AtomicInteger rollbacks = new AtomicInteger(0);
		LocationSharingService txService = createTxService(begins, commits, rollbacks);

		// Invalid coordinates fail before membership check and before opening any transaction
		assertThrows(LocationValidationException.class,
				() -> txService.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(99.0, 76.9, 5.0)));
		verify(groupMembershipClient, never()).isGroupMember(any(), any());
		assertEquals(0, begins.get());

		// Membership denial does not open a transaction, save coordinates, or publish events
		when(groupMembershipClient.isGroupMember(groupId, userId)).thenReturn(false);
		assertThrows(LocationAccessDeniedException.class,
				() -> txService.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(11.0, 76.9, 5.0)));
		assertEquals(0, begins.get());
		assertEquals(0, commits.get());
		verify(ephemeralLocationStore, never()).saveCoordinate(any(), any(), any(), any());
		verify(broadcastPublisher, never()).publish(any());
	}

	@Test
	void updateCoordinateRollbackDoesNotPublishEvent() {
		AtomicInteger begins = new AtomicInteger(0);
		AtomicInteger commits = new AtomicInteger(0);
		AtomicInteger rollbacks = new AtomicInteger(0);
		LocationSharingService txService = createTxService(begins, commits, rollbacks);

		LocationShareSession active = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(60), NOW.plusSeconds(600)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(active));
		when(ephemeralLocationStore.getCoordinate(groupId, userId))
				.thenReturn(Optional.of(new LiveCoordinate(11.0, 76.9, 10.0, NOW.minusMillis(500))));

		assertThrows(LocationRateLimitException.class,
				() -> txService.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(11.01, 76.95, 10.0)));

		assertEquals(1, begins.get());
		assertEquals(0, commits.get());
		assertEquals(1, rollbacks.get());
		verify(ephemeralLocationStore, never()).saveCoordinate(any(), any(), any(), any());
		verify(broadcastPublisher, never()).publish(any());
	}

	@Test
	void updateCoordinateCommitsExpirationBeforePublishingAndThrowing() {
		AtomicInteger begins = new AtomicInteger(0);
		AtomicInteger commits = new AtomicInteger(0);
		AtomicInteger rollbacks = new AtomicInteger(0);
		AtomicBoolean publishedAfterCommit = new AtomicBoolean(false);
		LocationSharingService txService = createTxService(begins, commits, rollbacks);

		LocationShareSession expired = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(600), NOW.minusSeconds(10)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(expired));
		doAnswer(inv -> {
			publishedAfterCommit.set(commits.get() == 1);
			return null;
		}).when(broadcastPublisher).publish(any(LocationBroadcastEvent.class));

		assertThrows(LocationSessionNotFoundException.class,
				() -> txService.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(11.0, 76.9, 5.0)));

		assertEquals(ShareSessionStatus.EXPIRED, expired.getStatus());
		assertEquals(1, begins.get());
		assertEquals(1, commits.get());
		assertEquals(0, rollbacks.get());
		assertTrue(publishedAfterCommit.get(), "SESSION_EXPIRED must publish after DB expiration commits");
		verify(ephemeralLocationStore).deleteCoordinate(groupId, userId);
	}

	@Test
	void updateCoordinateReturnsPersistedLocationEvenIfPostCommitPublishFails() {
		AtomicInteger begins = new AtomicInteger(0);
		AtomicInteger commits = new AtomicInteger(0);
		AtomicInteger rollbacks = new AtomicInteger(0);
		LocationSharingService txService = createTxService(begins, commits, rollbacks);

		LocationShareSession active = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(60), NOW.plusSeconds(600)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(active));
		when(ephemeralLocationStore.getCoordinate(groupId, userId)).thenReturn(Optional.empty());
		doThrow(new RuntimeException("broker error"))
				.when(broadcastPublisher).publish(any(LocationBroadcastEvent.class));

		LiveMemberLocationResponse updated = txService.updateCoordinate(
				groupId, userId, new UpdateCoordinateRequest(11.0168, 76.9558, 12.5)
		);

		assertEquals(11.0168, updated.latitude());
		assertEquals(1, commits.get());
		assertEquals(0, rollbacks.get());
	}

	@Test
	void suppressesStaleLocationUpdatedWhenStopSessionPublishesFirstAfterUpdateCommit() throws Exception {
		CountDownLatch updateCommitted = new CountDownLatch(1);
		CountDownLatch stopCompleted = new CountDownLatch(1);
		List<String> publishedEvents = new CopyOnWriteArrayList<>();

		LocationProperties properties = new LocationProperties();
		properties.setDefaultDuration(Duration.ofMinutes(60));
		properties.setMinDuration(Duration.ofMinutes(5));
		properties.setMaxDuration(Duration.ofHours(8));
		properties.setMaxAccuracyMeters(5000.0);
		properties.setMinUpdateInterval(Duration.ofSeconds(2));

		AtomicInteger commitCall = new AtomicInteger(0);
		PlatformTransactionManager coordinatingTxManager = new PlatformTransactionManager() {
			@Override
			public TransactionStatus getTransaction(TransactionDefinition definition) {
				TransactionSynchronizationManager.setActualTransactionActive(true);
				return new SimpleTransactionStatus(true);
			}

			@Override
			public void commit(TransactionStatus status) {
				TransactionSynchronizationManager.setActualTransactionActive(false);
				if (commitCall.incrementAndGet() == 1) {
					updateCommitted.countDown();
					try {
						assertTrue(stopCompleted.await(5, TimeUnit.SECONDS), "stopSession should complete before update resumes");
					} catch (InterruptedException ex) {
						Thread.currentThread().interrupt();
						throw new IllegalStateException(ex);
					}
				}
			}

			@Override
			public void rollback(TransactionStatus status) {
				TransactionSynchronizationManager.setActualTransactionActive(false);
			}
		};

		LocationSharingService concurrentService = new LocationSharingService(
				repository,
				groupMembershipClient,
				ephemeralLocationStore,
				broadcastPublisher,
				properties,
				Clock.fixed(NOW, ZoneOffset.UTC),
				coordinatingTxManager
		);

		LocationShareSession active = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(60), NOW.plusSeconds(600)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(active));
		when(ephemeralLocationStore.getCoordinate(groupId, userId)).thenReturn(Optional.empty());
		doAnswer(inv -> {
			LocationBroadcastEvent event = inv.getArgument(0);
			publishedEvents.add(event.eventType());
			return null;
		}).when(broadcastPublisher).publish(any(LocationBroadcastEvent.class));

		ExecutorService executor = Executors.newSingleThreadExecutor();
		try {
			Future<LiveMemberLocationResponse> updateFuture = executor.submit(() ->
					concurrentService.updateCoordinate(
							groupId, userId, new UpdateCoordinateRequest(11.0168, 76.9558, 12.5)
					)
			);

			assertTrue(updateCommitted.await(5, TimeUnit.SECONDS), "updateCoordinate should reach post-commit pause");
			concurrentService.stopSession(groupId, userId);
			stopCompleted.countDown();

			updateFuture.get(5, TimeUnit.SECONDS);
		} finally {
			executor.shutdownNow();
		}

		assertEquals(
				List.of(LocationBroadcastEvent.TYPE_STOPPED),
				publishedEvents,
				"Stale LOCATION_UPDATED must be suppressed after SESSION_STOPPED"
		);
		assertEquals(0, concurrentService.publishStateCount(),
				"PublishState entry must be evicted once session is terminated and no callbacks remain pending");
	}

	@Test
	void suppressesOutOfOrderOlderLocationUpdatedBehindNewerUpdateAndCleansUpState() throws Exception {
		CountDownLatch firstCommitted = new CountDownLatch(1);
		CountDownLatch secondPublished = new CountDownLatch(1);
		AtomicInteger commitCall = new AtomicInteger(0);
		List<Double> publishedLatitudes = new CopyOnWriteArrayList<>();

		LocationProperties properties = new LocationProperties();
		properties.setDefaultDuration(Duration.ofMinutes(60));
		properties.setMinDuration(Duration.ofMinutes(5));
		properties.setMaxDuration(Duration.ofHours(8));
		properties.setMaxAccuracyMeters(5000.0);
		properties.setMinUpdateInterval(Duration.ofSeconds(2));

		PlatformTransactionManager coordinatingTxManager = new PlatformTransactionManager() {
			@Override
			public TransactionStatus getTransaction(TransactionDefinition definition) {
				TransactionSynchronizationManager.setActualTransactionActive(true);
				return new SimpleTransactionStatus(true);
			}

			@Override
			public void commit(TransactionStatus status) {
				TransactionSynchronizationManager.setActualTransactionActive(false);
				if (commitCall.incrementAndGet() == 1) {
					firstCommitted.countDown();
					try {
						assertTrue(secondPublished.await(5, TimeUnit.SECONDS),
								"Update B should publish before Update A resumes");
					} catch (InterruptedException ex) {
						Thread.currentThread().interrupt();
						throw new IllegalStateException(ex);
					}
				}
			}

			@Override
			public void rollback(TransactionStatus status) {
				TransactionSynchronizationManager.setActualTransactionActive(false);
			}
		};

		LocationSharingService concurrentService = new LocationSharingService(
				repository,
				groupMembershipClient,
				ephemeralLocationStore,
				broadcastPublisher,
				properties,
				Clock.fixed(NOW, ZoneOffset.UTC),
				coordinatingTxManager
		);

		LocationShareSession active = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(60), NOW.plusSeconds(600)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(active));
		when(ephemeralLocationStore.getCoordinate(groupId, userId)).thenReturn(Optional.empty());
		doAnswer(inv -> {
			LocationBroadcastEvent event = inv.getArgument(0);
			if (LocationBroadcastEvent.TYPE_UPDATED.equals(event.eventType())) {
				publishedLatitudes.add(event.latitude());
			}
			return null;
		}).when(broadcastPublisher).publish(any(LocationBroadcastEvent.class));

		ExecutorService executor = Executors.newSingleThreadExecutor();
		try {
			Future<LiveMemberLocationResponse> firstUpdate = executor.submit(() ->
					concurrentService.updateCoordinate(
							groupId, userId, new UpdateCoordinateRequest(11.1000, 76.9000, 10.0)
					)
			);

			assertTrue(firstCommitted.await(5, TimeUnit.SECONDS), "Update A should reach post-commit pause");
			// Update B commits with a higher sequence and publishes first.
			concurrentService.updateCoordinate(
					groupId, userId, new UpdateCoordinateRequest(11.2000, 76.9500, 10.0)
			);
			secondPublished.countDown();

			firstUpdate.get(5, TimeUnit.SECONDS);
		} finally {
			executor.shutdownNow();
		}

		assertEquals(
				List.of(11.2000),
				publishedLatitudes,
				"Older out-of-order LOCATION_UPDATED (11.1000) must not overwrite newer update (11.2000)"
		);

		// Terminating the session with zero pending callbacks evicts PublishState (no leak).
		concurrentService.stopSession(groupId, userId);
		assertEquals(0, concurrentService.publishStateCount());
	}

	@Test
	void suppressesStaleSessionStoppedWhenNewSessionRestartsBeforeOldStopPublishes() throws Exception {
		CountDownLatch oldStopCommitted = new CountDownLatch(1);
		CountDownLatch newUpdatePublished = new CountDownLatch(1);
		AtomicInteger commitCall = new AtomicInteger(0);
		List<String> publishedEvents = new CopyOnWriteArrayList<>();

		LocationProperties properties = new LocationProperties();
		properties.setDefaultDuration(Duration.ofMinutes(60));
		properties.setMinDuration(Duration.ofMinutes(5));
		properties.setMaxDuration(Duration.ofHours(8));
		properties.setMaxAccuracyMeters(5000.0);
		properties.setMinUpdateInterval(Duration.ofSeconds(2));

		PlatformTransactionManager coordinatingTxManager = new PlatformTransactionManager() {
			@Override
			public TransactionStatus getTransaction(TransactionDefinition definition) {
				TransactionSynchronizationManager.setActualTransactionActive(true);
				return new SimpleTransactionStatus(true);
			}

			@Override
			public void commit(TransactionStatus status) {
				TransactionSynchronizationManager.setActualTransactionActive(false);
				if (commitCall.incrementAndGet() == 1) {
					oldStopCommitted.countDown();
					try {
						assertTrue(newUpdatePublished.await(5, TimeUnit.SECONDS),
								"New session update should publish before old SESSION_STOPPED resumes");
					} catch (InterruptedException ex) {
						Thread.currentThread().interrupt();
						throw new IllegalStateException(ex);
					}
				}
			}

			@Override
			public void rollback(TransactionStatus status) {
				TransactionSynchronizationManager.setActualTransactionActive(false);
			}
		};

		LocationSharingService concurrentService = new LocationSharingService(
				repository,
				groupMembershipClient,
				ephemeralLocationStore,
				broadcastPublisher,
				properties,
				Clock.fixed(NOW, ZoneOffset.UTC),
				coordinatingTxManager
		);

		LocationShareSession oldSession = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, NOW.minusSeconds(120), NOW.plusSeconds(600)
		);
		java.util.concurrent.atomic.AtomicReference<LocationShareSession> savedNewSession =
				new java.util.concurrent.atomic.AtomicReference<>();

		when(repository.findActiveForUpdate(groupId, userId))
				.thenReturn(Optional.of(oldSession))
				.thenReturn(Optional.empty())
				.thenAnswer(inv -> Optional.ofNullable(savedNewSession.get()));
		when(repository.save(any(LocationShareSession.class))).thenAnswer(inv -> {
			LocationShareSession s = inv.getArgument(0);
			if (s.getStatus() == ShareSessionStatus.ACTIVE && !s.getId().equals(oldSession.getId())) {
				savedNewSession.set(s);
			}
			return s;
		});
		when(ephemeralLocationStore.getCoordinate(groupId, userId)).thenReturn(Optional.empty());
		doAnswer(inv -> {
			LocationBroadcastEvent event = inv.getArgument(0);
			publishedEvents.add(event.eventType());
			return null;
		}).when(broadcastPublisher).publish(any(LocationBroadcastEvent.class));

		ExecutorService executor = Executors.newSingleThreadExecutor();
		try {
			// 1. Old session stops, commits DB, and pauses before publishing SESSION_STOPPED.
			Future<LocationShareSessionResponse> stopFuture = executor.submit(
					() -> concurrentService.stopSession(groupId, userId)
			);
			assertTrue(oldStopCommitted.await(5, TimeUnit.SECONDS));

			// 2. User starts a new session and sends a coordinate update.
			concurrentService.startOrRenewSession(groupId, userId, 30);
			concurrentService.updateCoordinate(
					groupId, userId, new UpdateCoordinateRequest(11.3000, 76.9900, 8.0)
			);
			newUpdatePublished.countDown();

			// 3. Old SESSION_STOPPED attempts to publish afterward.
			stopFuture.get(5, TimeUnit.SECONDS);
		} finally {
			executor.shutdownNow();
		}

		assertEquals(
				List.of(LocationBroadcastEvent.TYPE_UPDATED),
				publishedEvents,
				"Old SESSION_STOPPED must NOT remove the restarted session's marker"
		);
		assertEquals(1, concurrentService.publishStateCount(),
				"Restarted session PublishState must remain active and uncorrupted");
	}

	@Test
	void rollbackOfStartStopAndExpireRestoresPublishStateCleanly() {
		AtomicInteger begins = new AtomicInteger(0);
		AtomicInteger commits = new AtomicInteger(0);
		AtomicInteger rollbacks = new AtomicInteger(0);
		AtomicBoolean failNextCommit = new AtomicBoolean(false);

		LocationProperties properties = new LocationProperties();
		properties.setDefaultDuration(Duration.ofMinutes(60));
		properties.setMinDuration(Duration.ofMinutes(5));
		properties.setMaxDuration(Duration.ofHours(8));
		properties.setMaxAccuracyMeters(5000.0);
		properties.setMinUpdateInterval(Duration.ofSeconds(2));

		PlatformTransactionManager rollbackAwareTxManager = new PlatformTransactionManager() {
			@Override
			public TransactionStatus getTransaction(TransactionDefinition definition) {
				begins.incrementAndGet();
				TransactionSynchronizationManager.initSynchronization();
				TransactionSynchronizationManager.setActualTransactionActive(true);
				return new SimpleTransactionStatus(true);
			}

			@Override
			public void commit(TransactionStatus status) {
				if (failNextCommit.getAndSet(false)) {
					rollback(status);
					throw new IllegalStateException("Simulated commit failure");
				}
				try {
					TransactionSynchronizationManager.getSynchronizations()
							.forEach(s -> s.afterCompletion(org.springframework.transaction.support.TransactionSynchronization.STATUS_COMMITTED));
				} finally {
					TransactionSynchronizationManager.clearSynchronization();
					TransactionSynchronizationManager.setActualTransactionActive(false);
				}
				commits.incrementAndGet();
			}

			@Override
			public void rollback(TransactionStatus status) {
				try {
					TransactionSynchronizationManager.getSynchronizations()
							.forEach(s -> s.afterCompletion(org.springframework.transaction.support.TransactionSynchronization.STATUS_ROLLED_BACK));
				} finally {
					TransactionSynchronizationManager.clearSynchronization();
					TransactionSynchronizationManager.setActualTransactionActive(false);
				}
				rollbacks.incrementAndGet();
			}
		};

		LocationSharingService txService = new LocationSharingService(
				repository,
				groupMembershipClient,
				ephemeralLocationStore,
				broadcastPublisher,
				properties,
				Clock.fixed(NOW, ZoneOffset.UTC),
				rollbackAwareTxManager
		);

		// A. startOrRenewSession commit fails -> PublishState must NOT stay active/leaked
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.empty());
		failNextCommit.set(true);
		assertThrows(IllegalStateException.class, () -> txService.startOrRenewSession(groupId, userId, 30));
		assertEquals(0, txService.publishStateCount());

		// Start validly, then verify B. stopSession commit failure restores active PublishState
		LocationShareSessionResponse started = txService.startOrRenewSession(groupId, userId, 30);
		assertEquals(1, txService.publishStateCount());

		LocationShareSession active = new LocationShareSession(
				started.sessionId(), groupId, userId, NOW, NOW.plusSeconds(1800)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(active));
		failNextCommit.set(true);
		assertThrows(IllegalStateException.class, () -> txService.stopSession(groupId, userId));
		assertEquals(1, txService.publishStateCount());
		verify(broadcastPublisher, never()).publish(any());

		// Verify C. expiration commit failure restores PublishState and does NOT publish SESSION_EXPIRED
		LocationShareSession expired = new LocationShareSession(
				started.sessionId(), groupId, userId, NOW.minusSeconds(600), NOW.minusSeconds(10)
		);
		when(repository.findActiveForUpdate(groupId, userId)).thenReturn(Optional.of(expired));
		failNextCommit.set(true);
		assertThrows(IllegalStateException.class,
				() -> txService.updateCoordinate(groupId, userId, new UpdateCoordinateRequest(11.0, 76.9, 5.0)));
		assertEquals(1, txService.publishStateCount());
		verify(broadcastPublisher, never()).publish(any());
	}

	private LocationSharingService createTxService(
			AtomicInteger begins,
			AtomicInteger commits,
			AtomicInteger rollbacks
	) {
		LocationProperties properties = new LocationProperties();
		properties.setDefaultDuration(Duration.ofMinutes(60));
		properties.setMinDuration(Duration.ofMinutes(5));
		properties.setMaxDuration(Duration.ofHours(8));
		properties.setMaxAccuracyMeters(5000.0);
		properties.setMinUpdateInterval(Duration.ofSeconds(2));

		PlatformTransactionManager txManager = new PlatformTransactionManager() {
			@Override
			public TransactionStatus getTransaction(TransactionDefinition definition) {
				begins.incrementAndGet();
				TransactionSynchronizationManager.setActualTransactionActive(true);
				return new SimpleTransactionStatus(true);
			}

			@Override
			public void commit(TransactionStatus status) {
				TransactionSynchronizationManager.setActualTransactionActive(false);
				commits.incrementAndGet();
			}

			@Override
			public void rollback(TransactionStatus status) {
				TransactionSynchronizationManager.setActualTransactionActive(false);
				rollbacks.incrementAndGet();
			}
		};

		return new LocationSharingService(
				repository,
				groupMembershipClient,
				ephemeralLocationStore,
				broadcastPublisher,
				properties,
				Clock.fixed(NOW, ZoneOffset.UTC),
				txManager
		);
	}
}
