package com.circleup.chat.service;

import java.time.Duration;
import java.util.Objects;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/**
 * Lightweight Valkey-backed online presence tracker with short TTL.
 * Fails open to offline so transient Valkey blips never break chat messaging.
 */
@Service
public class ChatPresenceService {

	private static final Logger log = LoggerFactory.getLogger(ChatPresenceService.class);
	private static final String KEY_PREFIX = "circleup:chat:presence:";
	private static final Duration PRESENCE_TTL = Duration.ofSeconds(90);

	private final StringRedisTemplate redisTemplate;

	@Autowired
	public ChatPresenceService(StringRedisTemplate redisTemplate) {
		this.redisTemplate = Objects.requireNonNull(redisTemplate);
	}

	public void markOnline(UUID userId) {
		if (userId == null) return;
		try {
			redisTemplate.opsForValue().set(KEY_PREFIX + userId, "1", PRESENCE_TTL);
		} catch (RuntimeException ex) {
			log.warn("Unable to update chat presence online ({})", ex.getClass().getSimpleName());
		}
	}

	public void markOffline(UUID userId) {
		if (userId == null) return;
		try {
			redisTemplate.delete(KEY_PREFIX + userId);
		} catch (RuntimeException ex) {
			log.warn("Unable to clear chat presence ({})", ex.getClass().getSimpleName());
		}
	}

	public boolean isOnline(UUID userId) {
		if (userId == null) return false;
		try {
			return Boolean.TRUE.equals(redisTemplate.hasKey(KEY_PREFIX + userId));
		} catch (RuntimeException ex) {
			log.warn("Unable to read chat presence ({})", ex.getClass().getSimpleName());
			return false;
		}
	}
}
