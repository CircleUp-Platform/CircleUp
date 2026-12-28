package com.circleup.chat.websocket;

import com.circleup.chat.dto.ChatDtos.ChatBroadcastEvent;
import com.circleup.chat.service.ChatBroadcastPublisher;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

import java.util.Objects;
import java.util.UUID;

@Component
public class StompChatBroadcastPublisher implements ChatBroadcastPublisher {

	private final SimpMessagingTemplate messagingTemplate;

	public StompChatBroadcastPublisher(SimpMessagingTemplate messagingTemplate) {
		this.messagingTemplate = Objects.requireNonNull(messagingTemplate);
	}

	@Override
	public void publish(ChatBroadcastEvent event) {
		Objects.requireNonNull(event);
		UUID conversationId = Objects.requireNonNull(event.conversationId());
		messagingTemplate.convertAndSend(conversationDestination(conversationId), event);
	}

	public static String conversationDestination(UUID conversationId) {
		return "/topic/conversations." + conversationId + ".messages";
	}
}
