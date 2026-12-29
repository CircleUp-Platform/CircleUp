package com.circleup.media.service;

import com.circleup.media.entity.Media;
import com.circleup.media.entity.ThumbnailStatus;
import com.circleup.media.entity.UploadStatus;
import com.circleup.media.repository.MediaRepository;
import com.circleup.media.storage.MediaStorageClient;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Generates aspect-ratio-preserving PNG thumbnails for uploaded images using pure JDK ImageIO.
 * Re-encoding to RGB PNG strips EXIF/GPS/XMP metadata and requires no external native dependencies.
 */
@Service
public class ThumbnailService {

	public static final String THUMBNAIL_CONTENT_TYPE = "image/png";
	private static final Logger log = LoggerFactory.getLogger(ThumbnailService.class);

	private final MediaRepository mediaRepository;
	private final MediaStorageClient mediaStorageClient;
	private final TransactionTemplate transactionTemplate;
	private final boolean enabled;
	private final int maxDimension;
	private final long maxSourcePixels;
	private final ExecutorService executor;

	@Autowired
	public ThumbnailService(
			MediaRepository mediaRepository,
			MediaStorageClient mediaStorageClient,
			PlatformTransactionManager transactionManager,
			@Value("${circleup.media.thumbnail.enabled:true}") boolean enabled,
			@Value("${circleup.media.thumbnail.max-dimension:320}") int maxDimension,
			@Value("${circleup.media.thumbnail.max-source-pixels:50000000}") long maxSourcePixels
	) {
		this(
				mediaRepository,
				mediaStorageClient,
				new TransactionTemplate(Objects.requireNonNull(transactionManager, "transactionManager must not be null")),
				enabled,
				maxDimension,
				maxSourcePixels,
				createExecutor()
		);
	}

	public ThumbnailService(
			MediaRepository mediaRepository,
			MediaStorageClient mediaStorageClient,
			TransactionTemplate transactionTemplate,
			boolean enabled,
			int maxDimension,
			long maxSourcePixels,
			ExecutorService executor
	) {
		this.mediaRepository = Objects.requireNonNull(mediaRepository, "mediaRepository must not be null");
		this.mediaStorageClient = Objects.requireNonNull(mediaStorageClient, "mediaStorageClient must not be null");
		this.transactionTemplate = transactionTemplate;
		this.enabled = enabled;
		this.maxDimension = Math.max(32, maxDimension);
		this.maxSourcePixels = Math.max(1_000_000L, maxSourcePixels);
		this.executor = executor;
	}

	private static ExecutorService createExecutor() {
		AtomicInteger counter = new AtomicInteger(1);
		return Executors.newFixedThreadPool(2, runnable -> {
			Thread t = new Thread(runnable, "media-thumb-" + counter.getAndIncrement());
			t.setDaemon(true);
			return t;
		});
	}

	@PreDestroy
	void shutdown() {
		if (executor != null) {
			executor.shutdown();
		}
	}

	public boolean isEnabled() {
		return enabled;
	}

	public static String buildThumbnailKey(UUID groupId, UUID mediaId) {
		return "groups/" + groupId + "/thumbnails/" + mediaId + ".png";
	}

	/**
	 * Schedules non-blocking thumbnail generation after upload completion.
	 */
	public void generateThumbnailAsync(UUID mediaId, UUID groupId, String storageKey) {
		if (!enabled || mediaId == null || groupId == null || storageKey == null || storageKey.isBlank()) {
			return;
		}
		if (executor == null) {
			generateThumbnail(mediaId, groupId, storageKey);
			return;
		}
		try {
			executor.submit(() -> {
				try {
					generateThumbnail(mediaId, groupId, storageKey);
				} catch (RuntimeException ex) {
					log.warn("Async thumbnail generation failed for mediaId={}: {}", mediaId, ex.getMessage());
				}
			});
		} catch (RuntimeException ex) {
			log.warn("Unable to schedule thumbnail generation for mediaId={}: {}", mediaId, ex.getMessage());
		}
	}

	/**
	 * Synchronously generates and stores a thumbnail in MinIO, updating media metadata safely.
	 * Returns true if the thumbnail was generated and persisted, false otherwise.
	 */
	public boolean generateThumbnail(UUID mediaId, UUID groupId, String storageKey) {
		if (!enabled) {
			return false;
		}
		try {
			Optional<byte[]> rawOpt = mediaStorageClient.getObjectBytes(storageKey);
			if (rawOpt.isEmpty()) {
				log.warn("Cannot generate thumbnail because original object is missing for mediaId={}", mediaId);
				markThumbnailFailed(mediaId);
				return false;
			}
			byte[] rawBytes = rawOpt.get();
			byte[] thumbnailPng = createThumbnailPng(rawBytes, maxDimension, maxSourcePixels);
			String thumbnailKey = buildThumbnailKey(groupId, mediaId);

			mediaStorageClient.putObject(thumbnailKey, thumbnailPng, THUMBNAIL_CONTENT_TYPE);

			boolean attached = attachThumbnailIfActive(mediaId, thumbnailKey, THUMBNAIL_CONTENT_TYPE);
			if (!attached) {
				// Media item was deleted or fenced to FAILED while thumbnail was being generated; clean up orphan.
				safeDeleteObject(thumbnailKey);
				return false;
			}
			return true;
		} catch (IllegalArgumentException ex) {
			log.warn("Malformed or unsupported image for thumbnail mediaId={}: {}", mediaId, ex.getMessage());
			markThumbnailFailed(mediaId);
			return false;
		} catch (RuntimeException ex) {
			log.warn("Thumbnail processing failed for mediaId={}: {}", mediaId, ex.getMessage());
			markThumbnailFailed(mediaId);
			return false;
		}
	}

	/**
	 * Validates magic bytes, guards against decompression bombs, resizes preserving aspect ratio
	 * (without upscaling), and encodes to RGB PNG (stripping metadata).
	 */
	public static byte[] createThumbnailPng(byte[] rawBytes, int maxDimension, long maxSourcePixels) {
		if (rawBytes == null || rawBytes.length == 0 || !AvatarService.hasAllowedMagicBytes(rawBytes)) {
			throw new IllegalArgumentException("Unsupported or invalid image data.");
		}

		BufferedImage decoded = decodeSafely(rawBytes, maxSourcePixels);
		int srcW = decoded.getWidth();
		int srcH = decoded.getHeight();
		if (srcW <= 0 || srcH <= 0) {
			throw new IllegalArgumentException("Image has invalid dimensions.");
		}

		int targetW = srcW;
		int targetH = srcH;
		if (srcW > maxDimension || srcH > maxDimension) {
			double scale = Math.min((double) maxDimension / srcW, (double) maxDimension / srcH);
			targetW = Math.max(1, (int) Math.round(srcW * scale));
			targetH = Math.max(1, (int) Math.round(srcH * scale));
		}

		BufferedImage output = new BufferedImage(targetW, targetH, BufferedImage.TYPE_INT_RGB);
		Graphics2D g2d = output.createGraphics();
		try {
			g2d.setColor(Color.WHITE);
			g2d.fillRect(0, 0, targetW, targetH);
			g2d.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
			g2d.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
			g2d.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
			g2d.drawImage(decoded, 0, 0, targetW, targetH, null);
		} finally {
			g2d.dispose();
		}

		try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
			if (!ImageIO.write(output, "png", out)) {
				throw new IllegalStateException("PNG image writer is unavailable.");
			}
			return out.toByteArray();
		} catch (IOException ex) {
			throw new IllegalStateException("Failed to encode thumbnail PNG.", ex);
		}
	}

	private static BufferedImage decodeSafely(byte[] rawBytes, long maxSourcePixels) {
		try (ImageInputStream iis = ImageIO.createImageInputStream(new ByteArrayInputStream(rawBytes))) {
			if (iis == null) {
				throw new IllegalArgumentException("Unable to open image stream.");
			}
			Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
			if (!readers.hasNext()) {
				throw new IllegalArgumentException("No supported image decoder found for uploaded file.");
			}
			ImageReader reader = readers.next();
			try {
				reader.setInput(iis, true, true);
				int width = reader.getWidth(0);
				int height = reader.getHeight(0);
				if (width <= 0 || height <= 0 || ((long) width * (long) height) > maxSourcePixels) {
					throw new IllegalArgumentException("Image dimensions exceed safe processing limits.");
				}
				BufferedImage image = reader.read(0);
				if (image == null) {
					throw new IllegalArgumentException("Unable to decode image content.");
				}
				return image;
			} finally {
				reader.dispose();
			}
		} catch (IOException ex) {
			throw new IllegalArgumentException("Malformed image data.", ex);
		}
	}

	private boolean attachThumbnailIfActive(UUID mediaId, String thumbnailKey, String contentType) {
		Boolean result = executeInTransaction(() -> {
			Optional<Media> mediaOpt = mediaRepository.findByIdForUpdate(mediaId);
			if (mediaOpt.isEmpty()) {
				return false;
			}
			Media media = mediaOpt.get();
			if (media.getUploadStatus() != UploadStatus.READY) {
				return false;
			}
			media.setThumbnailKey(thumbnailKey);
			media.setThumbnailContentType(contentType);
			media.setThumbnailStatus(ThumbnailStatus.READY);
			mediaRepository.saveAndFlush(media);
			return true;
		});
		return Boolean.TRUE.equals(result);
	}

	private void markThumbnailFailed(UUID mediaId) {
		try {
			executeInTransaction(() -> {
				mediaRepository.findByIdForUpdate(mediaId).ifPresent(media -> {
					if (media.getUploadStatus() == UploadStatus.READY
							&& media.getThumbnailStatus() != ThumbnailStatus.READY) {
						media.setThumbnailStatus(ThumbnailStatus.FAILED);
						mediaRepository.saveAndFlush(media);
					}
				});
				return null;
			});
		} catch (RuntimeException ex) {
			log.warn("Failed to mark thumbnail status FAILED for mediaId={}: {}", mediaId, ex.getMessage());
		}
	}

	private void safeDeleteObject(String key) {
		try {
			mediaStorageClient.deleteObject(key);
		} catch (RuntimeException ex) {
			log.warn("Failed to delete orphaned thumbnail key={}: {}", key, ex.getMessage());
		}
	}

	private <T> T executeInTransaction(java.util.function.Supplier<T> action) {
		if (transactionTemplate == null) {
			return action.get();
		}
		return transactionTemplate.execute(status -> action.get());
	}
}
