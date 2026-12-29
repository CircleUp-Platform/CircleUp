package com.circleup.location.service;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import com.circleup.location.client.GroupMembershipClient;
import com.circleup.location.client.NotificationEventPublisher;
import com.circleup.location.config.LocationProperties;
import com.circleup.location.entity.LocationShareSession;
import com.circleup.location.repository.LocationShareSessionRepository;
import com.circleup.location.storage.EphemeralLocationStore;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class LocationNotificationIntegrationTest {

	private static final Instant NOW = Instant.parse("2026-12-28T12:00:00Z");

	@Test
	void startSessionPublishesToOtherMembersWithoutCoordinatesAndExcludesActor() {
		UUID groupId = UUID.randomUUID();
		UUID actorId = UUID.randomUUID();
		UUID memberId = UUID.randomUUID();

		LocationShareSessionRepository repo = mock(LocationShareSessionRepository.class);
		GroupMembershipClient groupClient = mock(GroupMembershipClient.class);
		EphemeralLocationStore store = mock(EphemeralLocationStore.class);
		LocationBroadcastPublisher broadcast = mock(LocationBroadcastPublisher.class);
		NotificationEventPublisher notif = mock(NotificationEventPublisher.class);

		when(groupClient.isGroupMember(groupId, actorId)).thenReturn(true);
		when(groupClient.listGroupMemberIds(groupId)).thenReturn(List.of(actorId, memberId));
		when(repo.findActiveForUpdate(groupId, actorId)).thenReturn(Optional.empty());
		when(repo.save(any(LocationShareSession.class))).thenAnswer(inv -> inv.getArgument(0));

		LocationSharingService service = new LocationSharingService(
				repo, groupClient, store, broadcast, new LocationProperties(),
				Clock.fixed(NOW, ZoneOffset.UTC), notif
		);

		var response = service.startOrRenewSession(groupId, actorId, 30);

		ArgumentCaptor<NotificationEventPublisher.NotificationPayload> captor =
				ArgumentCaptor.forClass(NotificationEventPublisher.NotificationPayload.class);
		verify(notif, times(1)).publishAfterCommit(captor.capture());

		var payload = captor.getValue();
		assertThat(payload.recipientUserId()).isEqualTo(memberId.toString());
		assertThat(payload.actorUserId()).isEqualTo(actorId.toString());
		assertThat(payload.type()).isEqualTo(NotificationType.LOCATION_SHARING_STARTED);
		assertThat(payload.referenceType()).isEqualTo(NotificationReferenceType.LOCATION);
		assertThat(payload.referenceId()).isEqualTo(response.sessionId().toString());
		assertThat(payload.groupId()).isEqualTo(groupId.toString());
		assertThat(payload.dedupKey()).isEqualTo(
				"LOCATION_SHARING_STARTED:" + response.sessionId() + ":" + memberId
		);
		assertThat(payload.body()).doesNotContain("lat").doesNotContain("lng");
	}

	@Test
	void renewActiveSessionDoesNotEmitDuplicateStartNotification() {
		UUID groupId = UUID.randomUUID();
		UUID actorId = UUID.randomUUID();
		LocationShareSession existing = new LocationShareSession(
				UUID.randomUUID(), groupId, actorId, NOW.minusSeconds(60), NOW.plusSeconds(1800)
		);

		LocationShareSessionRepository repo = mock(LocationShareSessionRepository.class);
		GroupMembershipClient groupClient = mock(GroupMembershipClient.class);
		EphemeralLocationStore store = mock(EphemeralLocationStore.class);
		LocationBroadcastPublisher broadcast = mock(LocationBroadcastPublisher.class);
		NotificationEventPublisher notif = mock(NotificationEventPublisher.class);

		when(groupClient.isGroupMember(groupId, actorId)).thenReturn(true);
		when(repo.findActiveForUpdate(groupId, actorId)).thenReturn(Optional.of(existing));
		when(repo.save(any(LocationShareSession.class))).thenAnswer(inv -> inv.getArgument(0));

		LocationSharingService service = new LocationSharingService(
				repo, groupClient, store, broadcast, new LocationProperties(),
				Clock.fixed(NOW, ZoneOffset.UTC), notif
		);

		service.startOrRenewSession(groupId, actorId, 30);

		verifyNoInteractions(notif);
	}

	@Test
	void stopSessionPublishesStoppedNotificationWithDeterministicDedupKey() {
		UUID groupId = UUID.randomUUID();
		UUID actorId = UUID.randomUUID();
		UUID memberId = UUID.randomUUID();
		UUID sessionId = UUID.randomUUID();
		LocationShareSession active = new LocationShareSession(
				sessionId, groupId, actorId, NOW.minusSeconds(60), NOW.plusSeconds(1800)
		);

		LocationShareSessionRepository repo = mock(LocationShareSessionRepository.class);
		GroupMembershipClient groupClient = mock(GroupMembershipClient.class);
		EphemeralLocationStore store = mock(EphemeralLocationStore.class);
		LocationBroadcastPublisher broadcast = mock(LocationBroadcastPublisher.class);
		NotificationEventPublisher notif = mock(NotificationEventPublisher.class);

		when(groupClient.isGroupMember(groupId, actorId)).thenReturn(true);
		when(groupClient.listGroupMemberIds(groupId)).thenReturn(List.of(actorId, memberId));
		when(repo.findActiveForUpdate(groupId, actorId)).thenReturn(Optional.of(active));
		when(repo.save(any(LocationShareSession.class))).thenAnswer(inv -> inv.getArgument(0));

		LocationSharingService service = new LocationSharingService(
				repo, groupClient, store, broadcast, new LocationProperties(),
				Clock.fixed(NOW, ZoneOffset.UTC), notif
		);

		service.stopSession(groupId, actorId);

		ArgumentCaptor<NotificationEventPublisher.NotificationPayload> captor =
				ArgumentCaptor.forClass(NotificationEventPublisher.NotificationPayload.class);
		verify(notif, times(1)).publishAfterCommit(captor.capture());

		var payload = captor.getValue();
		assertThat(payload.recipientUserId()).isEqualTo(memberId.toString());
		assertThat(payload.type()).isEqualTo(NotificationType.LOCATION_SHARING_STOPPED);
		assertThat(payload.referenceType()).isEqualTo(NotificationReferenceType.LOCATION);
		assertThat(payload.dedupKey()).isEqualTo(
				"LOCATION_SHARING_STOPPED:" + sessionId + ":" + memberId
		);
	}
}
