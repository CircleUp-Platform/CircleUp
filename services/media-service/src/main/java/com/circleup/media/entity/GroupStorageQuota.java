package com.circleup.media.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/**
 * Per-group storage quota row used both for optional per-group quota overrides
 * and for row-level pessimistic locking to serialize concurrent upload reservations.
 */
@Entity
@Table(name = "group_storage_quotas", schema = "media_service")
public class GroupStorageQuota {

	@Id
	@Column(name = "group_id", nullable = false, updatable = false)
	private UUID groupId;

	@Column(name = "quota_bytes")
	private Long quotaBytes;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	protected GroupStorageQuota() {
	}

	public GroupStorageQuota(UUID groupId, Long quotaBytes) {
		this.groupId = groupId;
		this.quotaBytes = quotaBytes;
		this.updatedAt = Instant.now();
	}

	@PrePersist
	@PreUpdate
	void touch() {
		this.updatedAt = Instant.now();
	}

	public UUID getGroupId() {
		return groupId;
	}

	public Long getQuotaBytes() {
		return quotaBytes;
	}

	public void setQuotaBytes(Long quotaBytes) {
		this.quotaBytes = quotaBytes;
	}

	public Instant getUpdatedAt() {
		return updatedAt;
	}
}
