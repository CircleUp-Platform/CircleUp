package com.circleup.location.repository;

import com.circleup.location.entity.LocationShareSession;
import com.circleup.location.entity.ShareSessionStatus;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class LocationSchemaAndRepositoryTest {

	@Autowired
	private LocationShareSessionRepository repository;

	@Test
	void enforcesAtMostOneActiveSessionPerUserAndGroup() {
		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		Instant now = Instant.now();

		LocationShareSession first = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, now, now.plusSeconds(1800)
		);
		repository.saveAndFlush(first);

		LocationShareSession duplicateActive = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, now.plusSeconds(5), now.plusSeconds(1800)
		);
		assertThrows(DataIntegrityViolationException.class, () -> repository.saveAndFlush(duplicateActive));
	}

	@Test
	void allowsMultipleHistoricalStoppedOrExpiredSessionsForSameUserAndGroup() {
		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		Instant now = Instant.now();

		LocationShareSession first = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, now, now.plusSeconds(1800)
		);
		first.stop(now.plusSeconds(60));
		repository.saveAndFlush(first);

		LocationShareSession second = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, now.plusSeconds(120), now.plusSeconds(1920)
		);
		repository.saveAndFlush(second);

		assertNull(first.getActiveUserId());
		assertEquals(userId, second.getActiveUserId());
		assertEquals(ShareSessionStatus.ACTIVE, second.getStatus());
	}

	@Test
	void rejectsExpiryBeforeOrEqualToStart() {
		Instant now = Instant.now();
		LocationShareSession invalid = new LocationShareSession(
				UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), now, now
		);
		assertThrows(DataIntegrityViolationException.class, () -> repository.saveAndFlush(invalid));
	}

	@Test
	void markExpiredIfActiveAtomicallyExpiresAndClearsMarker() {
		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		Instant start = Instant.now().minusSeconds(600);
		Instant expiredAt = Instant.now().minusSeconds(10);

		LocationShareSession session = new LocationShareSession(
				UUID.randomUUID(), groupId, userId, start, expiredAt
		);
		repository.saveAndFlush(session);

		Instant cutoff = Instant.now();
		List<LocationShareSession> candidates = repository.findExpiredActiveSessions(
				cutoff, PageRequest.of(0, 10)
		);
		assertTrue(candidates.stream().anyMatch(s -> s.getId().equals(session.getId())));

		int updated = repository.markExpiredIfActive(session.getId(), cutoff);
		assertEquals(1, updated);

		LocationShareSession reloaded = repository.findById(session.getId()).orElseThrow();
		assertEquals(ShareSessionStatus.EXPIRED, reloaded.getStatus());
		assertNull(reloaded.getActiveUserId());
	}
}
