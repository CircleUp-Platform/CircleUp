package com.circleup.media.service;

import com.circleup.media.client.GroupMembershipClient;
import com.circleup.media.client.PlatformRuleClient;
import com.circleup.media.config.MinioProperties;
import com.circleup.media.dto.CreateUploadUrlRequest;
import com.circleup.media.entity.MediaType;
import com.circleup.media.repository.AlbumRepository;
import com.circleup.media.repository.MediaRepository;
import com.circleup.media.storage.MediaStorageClient;
import org.junit.jupiter.api.Test;

import java.util.OptionalLong;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MediaDynamicRulesTest {

	@Test
	void initiateUploadRejectsOversizedImageBeforeSavingOrGeneratingUrl() {
		MediaRepository mediaRepo = mock(MediaRepository.class);
		AlbumRepository albumRepo = mock(AlbumRepository.class);
		GroupMembershipClient groupClient = mock(GroupMembershipClient.class);
		MediaStorageClient storageClient = mock(MediaStorageClient.class);
		MediaUploadValidator validator = mock(MediaUploadValidator.class);
		MinioProperties minioProps = mock(MinioProperties.class);
		PlatformRuleClient rules = mock(PlatformRuleClient.class);

		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		when(validator.validateAndNormalize(MediaType.IMAGE, "image/jpeg", 5_000_000L)).thenReturn("image/jpeg");
		when(groupClient.isGroupMember(groupId, userId)).thenReturn(true);
		when(rules.isEnabled()).thenReturn(true);
		when(rules.getOptionalLongRule("media.image.max_size_bytes", null, null)).thenReturn(OptionalLong.of(2_000_000L));

		MediaService service = new MediaService(mediaRepo, albumRepo, groupClient, storageClient, validator, minioProps, rules);
		CreateUploadUrlRequest req = new CreateUploadUrlRequest(groupId, null, "big.jpg", "image/jpeg", 5_000_000L, MediaType.IMAGE, null);

		assertThatThrownBy(() -> service.initiateUpload(req, userId, false))
				.isInstanceOf(InvalidRequestException.class)
				.hasMessageContaining("2000000");

		verify(mediaRepo, never()).saveAndFlush(any());
		verify(storageClient, never()).generatePresignedPutUrl(any(), any(), any());
	}

	@Test
	void initiateUploadRejectsWhenGroupStorageQuotaExceededWithoutOrphanObject() {
		MediaRepository mediaRepo = mock(MediaRepository.class);
		AlbumRepository albumRepo = mock(AlbumRepository.class);
		GroupMembershipClient groupClient = mock(GroupMembershipClient.class);
		MediaStorageClient storageClient = mock(MediaStorageClient.class);
		MediaUploadValidator validator = mock(MediaUploadValidator.class);
		MinioProperties minioProps = mock(MinioProperties.class);
		PlatformRuleClient rules = mock(PlatformRuleClient.class);

		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();
		when(validator.validateAndNormalize(MediaType.IMAGE, "image/jpeg", 3_000_000L)).thenReturn("image/jpeg");
		when(groupClient.isGroupMember(groupId, userId)).thenReturn(true);
		when(rules.isEnabled()).thenReturn(true);
		when(rules.getOptionalLongRule("media.image.max_size_bytes", null, null)).thenReturn(OptionalLong.of(10_485_760L));
		when(rules.getOptionalLongRule("media.group.storage_quota_bytes", null, null)).thenReturn(OptionalLong.of(5_000_000L));
		when(mediaRepo.sumActiveBytesByGroupId(groupId)).thenReturn(3_000_000L);

		MediaService service = new MediaService(mediaRepo, albumRepo, groupClient, storageClient, validator, minioProps, rules);
		CreateUploadUrlRequest req = new CreateUploadUrlRequest(groupId, null, "photo.jpg", "image/jpeg", 3_000_000L, MediaType.IMAGE, null);

		assertThatThrownBy(() -> service.initiateUpload(req, userId, false))
				.isInstanceOf(ResourceConflictException.class)
				.hasMessageContaining("quota exceeded");

		verify(mediaRepo, never()).saveAndFlush(any());
		verify(storageClient, never()).generatePresignedPutUrl(any(), any(), any());
	}
}
