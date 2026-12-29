package com.circleup.chat.service;

import com.circleup.chat.entity.MessageType;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ChatAttachmentValidatorTest {

	private final ChatAttachmentValidator validator = new ChatAttachmentValidator(ChatAttachmentValidator.DEFAULT_MAX_SIZE_BYTES);

	@Test
	void acceptsValidPngAndPdfAndTxt() {
		MockMultipartFile png = new MockMultipartFile("file", "photo.png", "image/png",
				new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A});
		var resPng = validator.validate(png);
		assertEquals("image/png", resPng.contentType());
		assertEquals(MessageType.IMAGE, resPng.messageType());

		MockMultipartFile pdf = new MockMultipartFile("file", "doc.pdf", "application/pdf",
				"%PDF-1.7\n".getBytes(StandardCharsets.UTF_8));
		var resPdf = validator.validate(pdf);
		assertEquals("application/pdf", resPdf.contentType());
		assertEquals(MessageType.FILE, resPdf.messageType());

		MockMultipartFile txt = new MockMultipartFile("file", "notes.txt", "text/plain",
				"hello world".getBytes(StandardCharsets.UTF_8));
		var resTxt = validator.validate(txt);
		assertEquals("text/plain", resTxt.contentType());
		assertEquals(MessageType.FILE, resTxt.messageType());

		MockMultipartFile voiceWebm = new MockMultipartFile("file", "voice-note-123.webm", "audio/webm",
				new byte[]{0x1A, 0x45, (byte) 0xDF, (byte) 0xA3, 0x01, 0x02});
		var resVoice = validator.validate(voiceWebm);
		assertEquals("audio/webm", resVoice.contentType());
		assertEquals(MessageType.AUDIO, resVoice.messageType());

		MockMultipartFile videoWebm = new MockMultipartFile("file", "clip.webm", "video/webm",
				new byte[]{0x1A, 0x45, (byte) 0xDF, (byte) 0xA3, 0x01, 0x02});
		var resVideo = validator.validate(videoWebm);
		assertEquals("video/webm", resVideo.contentType());
		assertEquals(MessageType.VIDEO, resVideo.messageType());
	}

	@Test
	void blocksExecutablesHtmlAndSvg() {
		assertThrows(IllegalArgumentException.class, () -> validator.validate(
				new MockMultipartFile("file", "evil.exe", "application/octet-stream", new byte[]{'M', 'Z', 1, 2})));
		assertThrows(IllegalArgumentException.class, () -> validator.validate(
				new MockMultipartFile("file", "page.html", "text/html", "<html></html>".getBytes(StandardCharsets.UTF_8))));
		assertThrows(IllegalArgumentException.class, () -> validator.validate(
				new MockMultipartFile("file", "icon.svg", "image/svg+xml", "<svg></svg>".getBytes(StandardCharsets.UTF_8))));
		assertThrows(IllegalArgumentException.class, () -> validator.validate(
				new MockMultipartFile("file", "run.sh", "text/plain", "#!/bin/sh\necho hi".getBytes(StandardCharsets.UTF_8))));
	}

	@Test
	void blocksSpoofedMagicBytes() {
		assertThrows(IllegalArgumentException.class, () -> validator.validate(
				new MockMultipartFile("file", "fake.jpg", "image/jpeg", "<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8))));
		assertThrows(IllegalArgumentException.class, () -> validator.validate(
				new MockMultipartFile("file", "fake.pdf", "application/pdf", new byte[]{'M', 'Z', 0x00, 0x01})));
		assertThrows(IllegalArgumentException.class, () -> validator.validate(
				new MockMultipartFile("file", "fake.txt", "text/plain", "<svg onload=alert(1)>".getBytes(StandardCharsets.UTF_8))));
	}

	@Test
	void rejectsOversizedFile() {
		ChatAttachmentValidator small = new ChatAttachmentValidator(10);
		assertThrows(IllegalArgumentException.class, () -> small.validate(
				new MockMultipartFile("file", "big.txt", "text/plain", "01234567890".getBytes(StandardCharsets.UTF_8))));
	}
}
