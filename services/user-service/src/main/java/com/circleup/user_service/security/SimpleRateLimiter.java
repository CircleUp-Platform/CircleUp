package com.circleup.user_service.security;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

import com.circleup.user_service.exception.RateLimitExceededException;

/**
 * Lightweight per-user sliding-window rate limiter for user search and friend
 * requests to prevent directory enumeration and request spam.
 */
@Component
public class SimpleRateLimiter {

    private final ConcurrentHashMap<String, Deque<Instant>> buckets = new ConcurrentHashMap<>();
    private final Clock clock;

    public SimpleRateLimiter() {
        this(Clock.systemUTC());
    }

    public SimpleRateLimiter(Clock clock) {
        this.clock = clock;
    }

    public void checkAllowed(String key, int maxRequests, Duration window, String message) {
        Instant now = clock.instant();
        Instant cutoff = now.minus(window);
        Deque<Instant> timestamps = buckets.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (timestamps) {
            while (!timestamps.isEmpty() && timestamps.peekFirst().isBefore(cutoff)) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= maxRequests) {
                throw new RateLimitExceededException(message);
            }
            timestamps.addLast(now);
        }
    }
}
