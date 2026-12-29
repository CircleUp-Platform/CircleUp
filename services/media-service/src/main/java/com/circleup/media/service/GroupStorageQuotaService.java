package com.circleup.media.service;

import com.circleup.media.client.PlatformRuleClient;
import com.circleup.media.entity.GroupStorageQuota;
import com.circleup.media.repository.GroupStorageQuotaRepository;
import com.circleup.media.repository.MediaRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.Objects;
import java.util.OptionalLong;
import java.util.UUID;

/**
 * Tracks and enforces per-group storage quotas using a row-level pessimistic lock on
 * {@code group_storage_quotas} so concurrent upload reservations cannot exceed the limit.
 */
@Service
public class GroupStorageQuotaService {

	public static final String RULE_KEY_GROUP_QUOTA = "media.group.storage_quota_bytes";

	private final MediaRepository mediaRepository;
	private final GroupStorageQuotaRepository quotaRepository;
	private final PlatformRuleClient platformRuleClient;
	private final long defaultGroupQuotaBytes;

	@Autowired
	public GroupStorageQuotaService(
			MediaRepository mediaRepository,
			GroupStorageQuotaRepository quotaRepository,
			org.springframework.beans.factory.ObjectProvider<PlatformRuleClient> platformRuleClientProvider,
			@Value("${circleup.media.quota.default-group-bytes:524288000}") long defaultGroupQuotaBytes
	) {
		this(
				mediaRepository,
				quotaRepository,
				platformRuleClientProvider != null ? platformRuleClientProvider.getIfAvailable() : null,
				defaultGroupQuotaBytes
		);
	}

	public GroupStorageQuotaService(
			MediaRepository mediaRepository,
			GroupStorageQuotaRepository quotaRepository,
			PlatformRuleClient platformRuleClient,
			long defaultGroupQuotaBytes
	) {
		this.mediaRepository = Objects.requireNonNull(mediaRepository, "mediaRepository must not be null");
		this.quotaRepository = quotaRepository;
		this.platformRuleClient = platformRuleClient;
		this.defaultGroupQuotaBytes = defaultGroupQuotaBytes;
	}

	/**
	 * Acquires a per-group pessimistic lock (when repository is wired) and verifies that adding
	 * {@code requestedBytes} will not exceed the effective group storage quota.
	 * Must be called inside the same transaction that persists the new PENDING media row.
	 */
	public void checkAndReserveQuota(UUID groupId, long requestedBytes) {
		Objects.requireNonNull(groupId, "groupId must not be null");

		Long groupOverride = null;
		if (quotaRepository != null) {
			quotaRepository.ensureRowExists(groupId);
			groupOverride = quotaRepository.findByGroupIdForUpdate(groupId)
					.map(GroupStorageQuota::getQuotaBytes)
					.orElse(null);
		}

		OptionalLong effectiveQuota = resolveEffectiveQuotaBytes(groupOverride);
		if (effectiveQuota.isEmpty() || effectiveQuota.getAsLong() <= 0) {
			return;
		}

		long limitBytes = effectiveQuota.getAsLong();
		long usedBytes = mediaRepository.sumActiveBytesByGroupId(groupId);
		if (usedBytes + requestedBytes > limitBytes) {
			throw new ResourceConflictException(
					"Group storage quota exceeded (" + limitBytes + " bytes limit)."
			);
		}
	}

	/**
	 * Returns current active usage (PENDING + READY) and effective quota for a group.
	 */
	public GroupStorageUsage getUsage(UUID groupId) {
		Objects.requireNonNull(groupId, "groupId must not be null");
		Long groupOverride = quotaRepository != null
				? quotaRepository.findById(groupId).map(GroupStorageQuota::getQuotaBytes).orElse(null)
				: null;
		OptionalLong effectiveQuota = resolveEffectiveQuotaBytes(groupOverride);
		long usedBytes = mediaRepository.sumActiveBytesByGroupId(groupId);
		Long quotaBytes = (effectiveQuota.isPresent() && effectiveQuota.getAsLong() > 0)
				? effectiveQuota.getAsLong()
				: null;
		Long remainingBytes = quotaBytes != null ? Math.max(0L, quotaBytes - usedBytes) : null;
		return new GroupStorageUsage(groupId, usedBytes, quotaBytes, remainingBytes);
	}

	private OptionalLong resolveEffectiveQuotaBytes(Long groupOverride) {
		if (groupOverride != null) {
			return OptionalLong.of(groupOverride);
		}
		if (platformRuleClient != null && platformRuleClient.isEnabled()) {
			OptionalLong dynamicRule = platformRuleClient.getOptionalLongRule(RULE_KEY_GROUP_QUOTA, null, null);
			if (dynamicRule.isPresent()) {
				return dynamicRule;
			}
		}
		if (defaultGroupQuotaBytes > 0) {
			return OptionalLong.of(defaultGroupQuotaBytes);
		}
		return OptionalLong.empty();
	}

	public record GroupStorageUsage(
			UUID groupId,
			long usedBytes,
			Long quotaBytes,
			Long remainingBytes
	) {
	}
}
