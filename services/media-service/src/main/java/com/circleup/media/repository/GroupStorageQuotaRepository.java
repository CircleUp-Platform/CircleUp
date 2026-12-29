package com.circleup.media.repository;

import com.circleup.media.entity.GroupStorageQuota;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.UUID;

public interface GroupStorageQuotaRepository extends JpaRepository<GroupStorageQuota, UUID> {

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("SELECT q FROM GroupStorageQuota q WHERE q.groupId = :groupId")
	Optional<GroupStorageQuota> findByGroupIdForUpdate(@Param("groupId") UUID groupId);

	@Modifying
	@Query(
			value = """
					INSERT INTO media_service.group_storage_quotas (group_id, updated_at)
					SELECT :groupId, CURRENT_TIMESTAMP
					WHERE NOT EXISTS (
						SELECT 1 FROM media_service.group_storage_quotas WHERE group_id = :groupId
					)
					""",
			nativeQuery = true
	)
	void ensureRowExists(@Param("groupId") UUID groupId);
}
