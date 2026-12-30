package com.circleup.media.controller;

import com.circleup.media.client.GroupMembershipClient;
import com.circleup.media.service.AvatarService;
import com.circleup.media.service.AvatarService.AvatarPayloadTooLargeException;
import com.circleup.media.service.AvatarService.GroupPhotoUploadResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/**
 * Private group photo upload and read endpoints.
 * Only verified group members may upload or view photos; ownership enforcement
 * when persisting the URL onto the group record is checked in Group Service.
 * All images are validated (magic bytes, max 5 MB), square-cropped to 512x512,
 * and re-encoded as PNG to strip all EXIF/GPS/XMP metadata.
 */
@RestController
@RequestMapping("/api/media/groups/{groupId}/photo")
public class GroupPhotoController {

	private static final Logger log = LoggerFactory.getLogger(GroupPhotoController.class);

	private final AvatarService avatarService;
	private final GroupMembershipClient groupMembershipClient;

	public GroupPhotoController(
			AvatarService avatarService,
			GroupMembershipClient groupMembershipClient
	) {
		this.avatarService = avatarService;
		this.groupMembershipClient = groupMembershipClient;
	}

	@PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<?> uploadGroupPhoto(
			@PathVariable("groupId") UUID groupId,
			@RequestParam("file") MultipartFile file,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		if (callerId == null) {
			return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
					.body(Map.of("code", "UNAUTHORIZED", "message", "Authentication is required."));
		}
		if (!groupMembershipClient.isGroupMember(groupId, callerId)) {
			return ResponseEntity.status(HttpStatus.FORBIDDEN)
					.body(Map.of("code", "FORBIDDEN", "message", "Only group members may upload a group photo."));
		}
		if (file == null || file.isEmpty()) {
			return ResponseEntity.badRequest()
					.body(Map.of("code", "INVALID_FILE", "message", "Please select an image file to upload."));
		}
		if (file.getSize() > avatarService.getMaxSizeBytes()) {
			long maxMb = Math.max(1L, Math.round(avatarService.getMaxSizeBytes() / (1024.0 * 1024.0)));
			return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE)
					.body(Map.of("code", "FILE_TOO_LARGE", "message", "Group photo must be " + maxMb + " MB or smaller."));
		}
		try {
			GroupPhotoUploadResult result = avatarService.uploadGroupPhoto(groupId, file.getBytes());
			return ResponseEntity.status(HttpStatus.CREATED).body(result);
		} catch (AvatarPayloadTooLargeException ex) {
			return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE)
					.body(Map.of("code", "FILE_TOO_LARGE", "message", ex.getMessage()));
		} catch (IllegalArgumentException ex) {
			return ResponseEntity.badRequest()
					.body(Map.of("code", "INVALID_FILE", "message", ex.getMessage()));
		} catch (IOException ex) {
			log.error("Failed to read uploaded group photo multipart stream", ex);
			return ResponseEntity.badRequest()
					.body(Map.of("code", "INVALID_FILE", "message", "Unable to read the uploaded file."));
		} catch (RuntimeException ex) {
			log.error("Group photo upload failed unexpectedly", ex);
			return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
					.body(Map.of("code", "UPLOAD_FAILED", "message", "Unable to upload group photo right now. Please try again."));
		}
	}

	@GetMapping("/{filename}")
	public ResponseEntity<byte[]> getGroupPhoto(
			@PathVariable("groupId") UUID groupId,
			@PathVariable("filename") String filename,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		if (callerId == null) {
			return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
		}
		if (!groupMembershipClient.isGroupMember(groupId, callerId)) {
			return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
		}
		return avatarService.getGroupPhotoBytes(groupId, filename)
				.map(bytes -> ResponseEntity.ok()
						.contentType(MediaType.IMAGE_PNG)
						.cacheControl(CacheControl.maxAge(1, TimeUnit.HOURS).cachePrivate())
						.body(bytes))
				.orElseGet(() -> ResponseEntity.notFound().build());
	}

	private static UUID extractUserId(Authentication authentication) {
		if (authentication == null || authentication.getName() == null) {
			return null;
		}
		try {
			return UUID.fromString(authentication.getName());
		} catch (IllegalArgumentException ex) {
			return null;
		}
	}
}
