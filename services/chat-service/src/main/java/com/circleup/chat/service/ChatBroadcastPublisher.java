package com.circleup.chat.service;

import com.circleup.chat.dto.ChatDtos.ChatBroadcastEvent;

public interface ChatBroadcastPublisher {
	void publish(ChatBroadcastEvent event);
}
