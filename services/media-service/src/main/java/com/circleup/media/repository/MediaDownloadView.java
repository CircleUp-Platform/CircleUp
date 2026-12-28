package com.circleup.media.repository;

import com.circleup.media.entity.AlbumVisibility;
import com.circleup.media.entity.ThumbnailStatus;
import com.circleup.media.entity.UploadStatus;

import java.util.UUID;

/**
 * Internal projection used for authorization, upload-status validation, and MinIO presigned GET generation.
 */
public record MediaDownloadView(
		UUID id,
		UUID groupId,
		UUID uploadedBy,
		AlbumVisibility albumVisibility,
		UUID albumCreatedBy,
		UploadStatus uploadStatus,
		String storageKey,
		String thumbnailKey,
		ThumbnailStatus thumbnailStatus
) {
	public MediaDownloadView(
			UUID id,
			UUID groupId,
			UUID uploadedBy,
			AlbumVisibility albumVisibility,
			UUID albumCreatedBy,
			UploadStatus uploadStatus,
			String storageKey
	) {
		this(id, groupId, uploadedBy, albumVisibility, albumCreatedBy, uploadStatus, storageKey, null, null);
	}
}
