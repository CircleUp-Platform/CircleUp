package com.circleup.media.service;

import com.circleup.media.entity.Media;
import com.circleup.media.entity.MediaType;
import com.circleup.media.entity.ThumbnailStatus;
import com.circleup.media.entity.UploadStatus;
import com.circleup.media.repository.MediaRepository;
import com.circleup.media.storage.MediaStorageClient;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ThumbnailServiceTest {

	@Mock
	private MediaRepository mediaRepository;

	@Mock
	private MediaStorageClient mediaStorageClient;

	private byte[] createPngBytes(int width, int height) throws Exception {
		BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
		Graphics2D g = img.createGraphics();
		g.setColor(Color.BLUE);
		g.fillRect(0, 0, width, height);
		g.dispose();
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		ImageIO.write(img, "png", out);
		return out.toByteArray();
	}

	@Test
	void createThumbnailPngPreservesLandscapeAspectRatio() throws Exception {
		byte[] src = createPngBytes(800, 400);
		byte[] thumb = ThumbnailService.createThumbnailPng(src, 320, 50_000_000L);
		BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(thumb));
		assertThat(decoded.getWidth()).isEqualTo(320);
		assertThat(decoded.getHeight()).isEqualTo(160);
	}

	@Test
	void createThumbnailPngPreservesPortraitAspectRatio() throws Exception {
		byte[] src = createPngBytes(400, 800);
		byte[] thumb = ThumbnailService.createThumbnailPng(src, 320, 50_000_000L);
		BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(thumb));
		assertThat(decoded.getWidth()).isEqualTo(160);
		assertThat(decoded.getHeight()).isEqualTo(320);
	}

	@Test
	void createThumbnailPngDoesNotUpscaleSmallImage() throws Exception {
		byte[] src = createPngBytes(100, 80);
		byte[] thumb = ThumbnailService.createThumbnailPng(src, 320, 50_000_000L);
		BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(thumb));
		assertThat(decoded.getWidth()).isEqualTo(100);
		assertThat(decoded.getHeight()).isEqualTo(80);
	}

	@Test
	void createThumbnailPngRejectsMalformedBytes() {
		byte[] bad = "not-an-image-at-all-bytes".getBytes();
		assertThatThrownBy(() -> ThumbnailService.createThumbnailPng(bad, 320, 50_000_000L))
				.isInstanceOf(IllegalArgumentException.class);
	}

	@Test
	void createThumbnailPngRejectsExcessiveDimensions() throws Exception {
		byte[] src = createPngBytes(1200, 1200);
		assertThatThrownBy(() -> ThumbnailService.createThumbnailPng(src, 320, 1_000_000L))
				.isInstanceOf(IllegalArgumentException.class)
				.hasMessageContaining("limits");
	}

	@Test
	void generateThumbnailStoresAndAttachesWhenMediaReady() throws Exception {
		UUID mediaId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		String key = "groups/" + groupId + "/media/photo.png";
		byte[] src = createPngBytes(640, 320);

		Media media = new Media();
		media.setId(mediaId);
		media.setGroupId(groupId);
		media.setMediaType(MediaType.IMAGE);
		media.setStorageKey(key);
		media.setUploadStatus(UploadStatus.READY);
		media.setThumbnailStatus(ThumbnailStatus.PENDING);

		when(mediaStorageClient.getObjectBytes(key)).thenReturn(Optional.of(src));
		when(mediaRepository.findByIdForUpdate(mediaId)).thenReturn(Optional.of(media));

		ThumbnailService service = new ThumbnailService(
				mediaRepository, mediaStorageClient, null, true, 320, 50_000_000L, null
		);
		boolean ok = service.generateThumbnail(mediaId, groupId, key);

		assertThat(ok).isTrue();
		assertThat(media.getThumbnailStatus()).isEqualTo(ThumbnailStatus.READY);
		assertThat(media.getThumbnailKey()).isEqualTo(ThumbnailService.buildThumbnailKey(groupId, mediaId));
		assertThat(media.getThumbnailContentType()).isEqualTo("image/png");
		verify(mediaStorageClient).putObject(eq(media.getThumbnailKey()), any(byte[].class), eq("image/png"));
	}

	@Test
	void generateThumbnailDeletesOrphanIfMediaWasDeletedConcurrently() throws Exception {
		UUID mediaId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		String key = "groups/" + groupId + "/media/photo.png";
		byte[] src = createPngBytes(640, 320);

		when(mediaStorageClient.getObjectBytes(key)).thenReturn(Optional.of(src));
		when(mediaRepository.findByIdForUpdate(mediaId)).thenReturn(Optional.empty());

		ThumbnailService service = new ThumbnailService(
				mediaRepository, mediaStorageClient, null, true, 320, 50_000_000L, null
		);
		boolean ok = service.generateThumbnail(mediaId, groupId, key);

		assertThat(ok).isFalse();
		verify(mediaStorageClient).deleteObject(ThumbnailService.buildThumbnailKey(groupId, mediaId));
	}

	@Test
	void generateThumbnailMarksFailedForMalformedImage() {
		UUID mediaId = UUID.randomUUID();
		UUID groupId = UUID.randomUUID();
		String key = "groups/" + groupId + "/media/corrupt.png";

		Media media = new Media();
		media.setId(mediaId);
		media.setUploadStatus(UploadStatus.READY);
		media.setThumbnailStatus(ThumbnailStatus.PENDING);

		when(mediaStorageClient.getObjectBytes(key)).thenReturn(Optional.of("corrupt-data-not-png".getBytes()));
		when(mediaRepository.findByIdForUpdate(mediaId)).thenReturn(Optional.of(media));

		ThumbnailService service = new ThumbnailService(
				mediaRepository, mediaStorageClient, null, true, 320, 50_000_000L, null
		);
		boolean ok = service.generateThumbnail(mediaId, groupId, key);

		assertThat(ok).isFalse();
		assertThat(media.getThumbnailStatus()).isEqualTo(ThumbnailStatus.FAILED);
		verify(mediaStorageClient, never()).putObject(any(), any(), any());
	}
}
