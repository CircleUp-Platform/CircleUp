package com.circleup.location.websocket;

import com.circleup.location.dto.LocationBroadcastEvent;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class StompLocationBroadcastPublisherTest {

	@Test
	void publishesEventToGroupScopedDestination() {
		SimpMessagingTemplate template = mock(SimpMessagingTemplate.class);
		StompLocationBroadcastPublisher publisher = new StompLocationBroadcastPublisher(template);

		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		Instant now = Instant.now();
		LocationBroadcastEvent event = new LocationBroadcastEvent(
				LocationBroadcastEvent.TYPE_UPDATED,
				groupId,
				userId,
				11.0168,
				76.9558,
				10.0,
				now,
				now.plusSeconds(1800)
		);

		publisher.publish(event);

		assertEquals("/topic/groups." + groupId + ".location", StompLocationBroadcastPublisher.groupDestination(groupId));
		verify(template).convertAndSend("/topic/groups." + groupId + ".location", event);
	}

	@Test
	void publishesStopAndExpiredLifecycleEvents() {
		SimpMessagingTemplate template = mock(SimpMessagingTemplate.class);
		StompLocationBroadcastPublisher publisher = new StompLocationBroadcastPublisher(template);

		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		Instant now = Instant.now();
		LocationBroadcastEvent stopped = new LocationBroadcastEvent(
				LocationBroadcastEvent.TYPE_STOPPED, groupId, userId, null, null, null, now, now
		);
		LocationBroadcastEvent expired = new LocationBroadcastEvent(
				LocationBroadcastEvent.TYPE_EXPIRED, groupId, userId, null, null, null, now, now
		);

		publisher.publish(stopped);
		publisher.publish(expired);

		verify(template).convertAndSend("/topic/groups." + groupId + ".location", stopped);
		verify(template).convertAndSend("/topic/groups." + groupId + ".location", expired);
	}

	@Test
	void rejectsNullEventOrGroupId() {
		SimpMessagingTemplate template = mock(SimpMessagingTemplate.class);
		StompLocationBroadcastPublisher publisher = new StompLocationBroadcastPublisher(template);

		assertThrows(NullPointerException.class, () -> publisher.publish(null));
		LocationBroadcastEvent noGroup = new LocationBroadcastEvent(
				LocationBroadcastEvent.TYPE_STOPPED, null, UUID.randomUUID(), null, null, null, Instant.now(), Instant.now()
		);
		assertThrows(NullPointerException.class, () -> publisher.publish(noGroup));
	}
}
