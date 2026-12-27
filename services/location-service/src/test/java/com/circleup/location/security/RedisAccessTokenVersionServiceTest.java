package com.circleup.location.security;

import com.circleup.location.config.JwtProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class RedisAccessTokenVersionServiceTest {

	private StringRedisTemplate redisTemplate;
	private ValueOperations<String, String> valueOps;
	private RedisAccessTokenVersionService service;

	@BeforeEach
	@SuppressWarnings("unchecked")
	void setUp() {
		redisTemplate = mock(StringRedisTemplate.class);
		valueOps = mock(ValueOperations.class);
		when(redisTemplate.opsForValue()).thenReturn(valueOps);

		JwtProperties props = new JwtProperties();
		props.setSecret("circleup-test-only-signing-secret-key-minimum-32-bytes");
		props.getRevocation().setKeyPrefix("circleup:auth");
		service = new RedisAccessTokenVersionService(redisTemplate, props);
	}

	@Test
	void returnsValidOnlyWhenCachedVersionMatches() {
		UUID userId = UUID.randomUUID();
		String key = "circleup:auth:tv:" + userId;

		when(valueOps.get(key)).thenReturn("3");
		assertEquals(AccessTokenVersionStore.ValidationStatus.VALID, service.validateTokenVersion(userId, 3L));
		assertEquals(AccessTokenVersionStore.ValidationStatus.REVOKED, service.validateTokenVersion(userId, 2L));
	}

	@Test
	void failsClosedAsRevokedOnMissingDisabledOrCorruptEntries() {
		UUID userId = UUID.randomUUID();
		String key = "circleup:auth:tv:" + userId;

		when(valueOps.get(key)).thenReturn(null);
		assertEquals(AccessTokenVersionStore.ValidationStatus.REVOKED, service.validateTokenVersion(userId, 0L));

		when(valueOps.get(key)).thenReturn("DISABLED");
		assertEquals(AccessTokenVersionStore.ValidationStatus.REVOKED, service.validateTokenVersion(userId, 0L));

		when(valueOps.get(key)).thenReturn("not-a-number");
		assertEquals(AccessTokenVersionStore.ValidationStatus.REVOKED, service.validateTokenVersion(userId, 0L));
	}

	@Test
	void returnsUnavailableOnRedisOutage() {
		UUID userId = UUID.randomUUID();
		String key = "circleup:auth:tv:" + userId;
		when(valueOps.get(key)).thenThrow(new RedisConnectionFailureException("Redis down"));

		assertEquals(AccessTokenVersionStore.ValidationStatus.UNAVAILABLE, service.validateTokenVersion(userId, 0L));
	}
}
