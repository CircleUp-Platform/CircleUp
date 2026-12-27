package com.circleup.media.dto;

import com.circleup.media.entity.Media;
import com.circleup.media.entity.MediaType;
import com.circleup.media.entity.UploadStatus;

import java.time.Instant;
import java.util.UUID;

/**
 * Safe read-only administrative projection of a media item.
 * Intentionally omits storageBucket, storageKey, presigned download URLs, and credentials.
 */
public record AdminMediaItemResponse(
		UUID id,
		UUID albumId,
		UUID groupId,
		UUID uploadedBy,
		MediaType mediaType,
		String originalFilename,
		String contentType,
		Long fileSizeBytes,
		UploadStatus uploadStatus,
		String caption,
		Instant createdAt,
		Instant updatedAt
) {
	public static AdminMediaItemResponse from(Media media) {
		return new AdminMediaItemResponse(
				media.getId(),
				media.getAlbum() != null ? media.getAlbum().getId() : null,
				media.getGroupId(),
				media.getUploadedBy(),
				media.getMediaType(),
				media.getOriginalFilename(),
				media.getContentType(),
				media.getFileSizeBytes(),
				media.getUploadStatus(),
				media.getCaption(),
				media.getCreatedAt(),
				media.getUpdatedAt()
		);
	}
}
