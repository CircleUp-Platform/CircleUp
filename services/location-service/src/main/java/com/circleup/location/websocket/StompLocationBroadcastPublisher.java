package com.circleup.location.websocket;

import com.circleup.location.dto.LocationBroadcastEvent;
import com.circleup.location.service.LocationBroadcastPublisher;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

import java.util.Objects;
import java.util.UUID;

@Component
public class StompLocationBroadcastPublisher implements LocationBroadcastPublisher {

	private final SimpMessagingTemplate messagingTemplate;

	public StompLocationBroadcastPublisher(SimpMessagingTemplate messagingTemplate) {
		this.messagingTemplate = Objects.requireNonNull(messagingTemplate, "messagingTemplate must not be null");
	}

	@Override
	public void publish(LocationBroadcastEvent event) {
		Objects.requireNonNull(event, "event must not be null");
		UUID groupId = Objects.requireNonNull(event.groupId(), "event.groupId must not be null");
		messagingTemplate.convertAndSend(groupDestination(groupId), event);
	}

	public static String groupDestination(UUID groupId) {
		Objects.requireNonNull(groupId, "groupId must not be null");
		return "/topic/groups." + groupId + ".location";
	}
}
