package com.circleup.media.service;

import com.circleup.media.client.PlatformRuleClient;
import com.circleup.media.entity.GroupStorageQuota;
import com.circleup.media.repository.GroupStorageQuotaRepository;
import com.circleup.media.repository.MediaRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;
import java.util.OptionalLong;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class GroupStorageQuotaServiceTest {

	@Mock
	private MediaRepository mediaRepository;

	@Mock
	private GroupStorageQuotaRepository quotaRepository;

	@Mock
	private PlatformRuleClient platformRuleClient;

	@Test
	void allowsUploadAtExactDefaultQuotaBoundary() {
		UUID groupId = UUID.randomUUID();
		when(quotaRepository.findByGroupIdForUpdate(groupId)).thenReturn(Optional.empty());
		when(platformRuleClient.isEnabled()).thenReturn(false);
		when(mediaRepository.sumActiveBytesByGroupId(groupId)).thenReturn(600L);

		GroupStorageQuotaService service = new GroupStorageQuotaService(
				mediaRepository, quotaRepository, platformRuleClient, 1000L
		);
		assertThatCode(() -> service.checkAndReserveQuota(groupId, 400L)).doesNotThrowAnyException();
		verify(quotaRepository).ensureRowExists(groupId);
		verify(quotaRepository).findByGroupIdForUpdate(groupId);
	}

	@Test
	void rejectsUploadExceedingQuotaByOneByte() {
		UUID groupId = UUID.randomUUID();
		when(quotaRepository.findByGroupIdForUpdate(groupId)).thenReturn(Optional.empty());
		when(platformRuleClient.isEnabled()).thenReturn(false);
		when(mediaRepository.sumActiveBytesByGroupId(groupId)).thenReturn(600L);

		GroupStorageQuotaService service = new GroupStorageQuotaService(
				mediaRepository, quotaRepository, platformRuleClient, 1000L
		);
		assertThatThrownBy(() -> service.checkAndReserveQuota(groupId, 401L))
				.isInstanceOf(ResourceConflictException.class)
				.hasMessageContaining("quota exceeded");
	}

	@Test
	void dynamicPlatformRuleOverridesDefaultQuota() {
		UUID groupId = UUID.randomUUID();
		when(quotaRepository.findByGroupIdForUpdate(groupId)).thenReturn(Optional.empty());
		when(platformRuleClient.isEnabled()).thenReturn(true);
		when(platformRuleClient.getOptionalLongRule("media.group.storage_quota_bytes", null, null))
				.thenReturn(OptionalLong.of(500L));
		when(mediaRepository.sumActiveBytesByGroupId(groupId)).thenReturn(400L);

		GroupStorageQuotaService service = new GroupStorageQuotaService(
				mediaRepository, quotaRepository, platformRuleClient, 10_000L
		);
		assertThatThrownBy(() -> service.checkAndReserveQuota(groupId, 200L))
				.isInstanceOf(ResourceConflictException.class)
				.hasMessageContaining("500");
	}

	@Test
	void explicitGroupOverrideTakesPrecedence() {
		UUID groupId = UUID.randomUUID();
		when(quotaRepository.findByGroupIdForUpdate(groupId))
				.thenReturn(Optional.of(new GroupStorageQuota(groupId, 2000L)));
		when(mediaRepository.sumActiveBytesByGroupId(groupId)).thenReturn(1500L);

		GroupStorageQuotaService service = new GroupStorageQuotaService(
				mediaRepository, quotaRepository, platformRuleClient, 500L
		);
		assertThatCode(() -> service.checkAndReserveQuota(groupId, 400L)).doesNotThrowAnyException();
	}

	@Test
	void getUsageReturnsRemainingBytes() {
		UUID groupId = UUID.randomUUID();
		when(quotaRepository.findById(groupId)).thenReturn(Optional.empty());
		when(platformRuleClient.isEnabled()).thenReturn(false);
		when(mediaRepository.sumActiveBytesByGroupId(groupId)).thenReturn(350L);

		GroupStorageQuotaService service = new GroupStorageQuotaService(
				mediaRepository, quotaRepository, platformRuleClient, 1000L
		);
		var usage = service.getUsage(groupId);
		assertThat(usage.usedBytes()).isEqualTo(350L);
		assertThat(usage.quotaBytes()).isEqualTo(1000L);
		assertThat(usage.remainingBytes()).isEqualTo(650L);
	}
}
