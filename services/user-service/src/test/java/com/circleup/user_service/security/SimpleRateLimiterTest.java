package com.circleup.user_service.security;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import org.junit.jupiter.api.Test;

import com.circleup.user_service.exception.RateLimitExceededException;

class SimpleRateLimiterTest {

    @Test
    void enforcesWindowPerKeyAndAllowsRequestsAfterExpiry() {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-29T07:00:00Z"));
        SimpleRateLimiter limiter = new SimpleRateLimiter(clock);

        limiter.checkAllowed("user-a", 1, Duration.ofMinutes(1), "Too many requests.");
        RateLimitExceededException error = assertThrows(
                RateLimitExceededException.class,
                () -> limiter.checkAllowed("user-a", 1, Duration.ofMinutes(1), "Too many requests."));
        assertEquals("Too many requests.", error.getMessage());
        assertDoesNotThrow(() ->
                limiter.checkAllowed("user-b", 1, Duration.ofMinutes(1), "Too many requests."));

        clock.advance(Duration.ofSeconds(61));
        assertDoesNotThrow(() ->
                limiter.checkAllowed("user-a", 1, Duration.ofMinutes(1), "Too many requests."));
    }

    private static final class MutableClock extends Clock {
        private Instant current;

        private MutableClock(Instant current) {
            this.current = current;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return current;
        }

        private void advance(Duration duration) {
            current = current.plus(duration);
        }
    }
}
