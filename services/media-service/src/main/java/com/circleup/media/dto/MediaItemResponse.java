package com.circleup.media.dto;

import com.circleup.media.entity.MediaType;
import com.circleup.media.entity.ThumbnailStatus;
import com.circleup.media.entity.UploadStatus;

import java.time.Instant;
import java.util.UUID;

/**
 * Public API representation of a media item without internal storage bucket/key details.
 */
public record MediaItemResponse(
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
		ThumbnailStatus thumbnailStatus,
		String thumbnailUrl
) {
	/**
	 * Backwards-compatible 11-argument constructor (no thumbnail metadata).
	 */
	public MediaItemResponse(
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
			Instant createdAt
	) {
		this(id, albumId, groupId, uploadedBy, mediaType, originalFilename, contentType,
				fileSizeBytes, uploadStatus, caption, createdAt, null, null);
	}

	/**
	 * 12-argument constructor used by JPQL projections; derives public thumbnail URL when READY.
	 */
	public MediaItemResponse(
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
			ThumbnailStatus thumbnailStatus
	) {
		this(
				id, albumId, groupId, uploadedBy, mediaType, originalFilename, contentType,
				fileSizeBytes, uploadStatus, caption, createdAt, thumbnailStatus,
				(thumbnailStatus == ThumbnailStatus.READY && id != null)
						? "/api/media/" + id + "/thumbnail-url"
						: null
		);
	}
}
