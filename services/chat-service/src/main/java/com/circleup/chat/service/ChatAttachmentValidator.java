package com.circleup.chat.service;

import com.circleup.chat.entity.MessageType;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;

/**
 * Validates chat attachments against size limits, blocked extensions/MIME types
 * (executables, HTML, SVG), and server-side magic-byte signatures.
 */
@Component
public class ChatAttachmentValidator {

	public static final long DEFAULT_MAX_SIZE_BYTES = 26_214_400L; // 25 MiB

	private static final Set<String> BLOCKED_EXTENSIONS = Set.of(
			".exe", ".msi", ".bat", ".cmd", ".sh", ".bash", ".ps1", ".dll", ".so",
			".jar", ".war", ".class", ".com", ".scr", ".vbs", ".vbe", ".js", ".mjs",
			".cjs", ".jse", ".hta", ".cpl", ".pif", ".php", ".py", ".rb", ".pl",
			".html", ".htm", ".xhtml", ".shtml", ".mht", ".mhtml", ".svg", ".svgz", ".xml"
	);

	private static final Set<String> BLOCKED_MIME_PREFIXES = Set.of(
			"text/html",
			"application/xhtml+xml",
			"image/svg+xml",
			"text/xml",
			"application/xml",
			"application/javascript",
			"text/javascript",
			"application/x-msdownload",
			"application/x-executable",
			"application/x-sh",
			"application/x-shellscript",
			"application/java-archive",
			"application/x-bat",
			"application/x-dosexec"
	);

	private static final Set<String> ALLOWED_EXTENSIONS = Set.of(
			".jpg", ".jpeg", ".png", ".webp", ".gif",
			".mp4", ".webm", ".mov",
			".mp3", ".wav", ".ogg", ".m4a",
			".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".zip"
	);

	private final long maxSizeBytes;

	public ChatAttachmentValidator(
			@Value("${circleup.chat.attachments.max-size-bytes:26214400}") long maxSizeBytes
	) {
		this.maxSizeBytes = maxSizeBytes > 0 ? maxSizeBytes : DEFAULT_MAX_SIZE_BYTES;
	}

	public long getMaxSizeBytes() {
		return maxSizeBytes;
	}

	public ValidatedAttachment validate(MultipartFile file) {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("Attachment file must not be empty.");
		}
		if (file.getSize() > maxSizeBytes) {
			throw new IllegalArgumentException(
					"Attachment exceeds the maximum allowed size of " + (maxSizeBytes / (1024 * 1024)) + " MB."
			);
		}

		String originalName = sanitizeFilename(file.getOriginalFilename());
		String ext = extensionOf(originalName);
		if (BLOCKED_EXTENSIONS.contains(ext)) {
			throw new IllegalArgumentException("This file type (" + ext + ") is blocked for security reasons.");
		}
		if (!ALLOWED_EXTENSIONS.contains(ext)) {
			throw new IllegalArgumentException(
					"Unsupported file type. Allowed: photos, videos, audio, PDF, Word, Excel, PowerPoint, TXT, and ZIP."
			);
		}

		String declaredMime = normalizeMime(file.getContentType());
		if (BLOCKED_MIME_PREFIXES.contains(declaredMime) || declaredMime.contains("svg") || declaredMime.contains("html")) {
			throw new IllegalArgumentException("This MIME type is blocked for security reasons.");
		}

		byte[] header = readHeader(file, 512);
		String detectedMime = verifyMagicBytes(ext, header, declaredMime);
		MessageType type = classifyType(ext, detectedMime);
		return new ValidatedAttachment(originalName, detectedMime, file.getSize(), type);
	}

	private String verifyMagicBytes(String ext, byte[] h, String declaredMime) {
		if (h.length == 0) {
			throw new IllegalArgumentException("Attachment content is empty or unreadable.");
		}
		// Block HTML / SVG / executable headers regardless of extension
		String textStart = new String(h, 0, Math.min(h.length, 256), StandardCharsets.UTF_8)
				.trim().toLowerCase(Locale.ROOT);
		if (textStart.startsWith("<!doctype html") || textStart.startsWith("<html")
				|| textStart.startsWith("<svg") || textStart.contains("<script")
				|| (textStart.startsWith("<?xml") && textStart.contains("<svg"))) {
			throw new IllegalArgumentException("HTML and SVG content is blocked for security reasons.");
		}
		if (h.length >= 2 && h[0] == 'M' && h[1] == 'Z') {
			throw new IllegalArgumentException("Executable content is blocked for security reasons.");
		}
		if (h.length >= 4 && h[0] == 0x7F && h[1] == 'E' && h[2] == 'L' && h[3] == 'F') {
			throw new IllegalArgumentException("Executable content is blocked for security reasons.");
		}
		if (h.length >= 2 && h[0] == '#' && h[1] == '!') {
			throw new IllegalArgumentException("Script content is blocked for security reasons.");
		}

		return switch (ext) {
			case ".jpg", ".jpeg" -> {
				require(h.length >= 3 && (h[0] & 0xFF) == 0xFF && (h[1] & 0xFF) == 0xD8 && (h[2] & 0xFF) == 0xFF,
						"File content does not match a valid JPEG image.");
				yield "image/jpeg";
			}
			case ".png" -> {
				require(h.length >= 4 && (h[0] & 0xFF) == 0x89 && h[1] == 'P' && h[2] == 'N' && h[3] == 'G',
						"File content does not match a valid PNG image.");
				yield "image/png";
			}
			case ".gif" -> {
				require(h.length >= 4 && h[0] == 'G' && h[1] == 'I' && h[2] == 'F' && h[3] == '8',
						"File content does not match a valid GIF image.");
				yield "image/gif";
			}
			case ".webp" -> {
				require(h.length >= 12 && matchesAscii(h, 0, "RIFF") && matchesAscii(h, 8, "WEBP"),
						"File content does not match a valid WebP image.");
				yield "image/webp";
			}
			case ".pdf" -> {
				require(h.length >= 4 && matchesAscii(h, 0, "%PDF"),
						"File content does not match a valid PDF document.");
				yield "application/pdf";
			}
			case ".zip" -> {
				require(isZip(h), "File content does not match a valid ZIP archive.");
				yield "application/zip";
			}
			case ".docx" -> {
				require(isZip(h), "File content does not match a valid Word (.docx) document.");
				yield "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
			}
			case ".xlsx" -> {
				require(isZip(h), "File content does not match a valid Excel (.xlsx) spreadsheet.");
				yield "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
			}
			case ".pptx" -> {
				require(isZip(h), "File content does not match a valid PowerPoint (.pptx) presentation.");
				yield "application/vnd.openxmlformats-officedocument.presentationml.presentation";
			}
			case ".doc" -> {
				require(isOle(h), "File content does not match a valid Word (.doc) document.");
				yield "application/msword";
			}
			case ".xls" -> {
				require(isOle(h), "File content does not match a valid Excel (.xls) spreadsheet.");
				yield "application/vnd.ms-excel";
			}
			case ".ppt" -> {
				require(isOle(h), "File content does not match a valid PowerPoint (.ppt) presentation.");
				yield "application/vnd.ms-powerpoint";
			}
			case ".mp4" -> {
				require(h.length >= 8 && matchesAscii(h, 4, "ftyp"),
						"File content does not match a valid MP4 video.");
				yield "video/mp4";
			}
			case ".mov" -> {
				require(h.length >= 8 && (matchesAscii(h, 4, "ftyp") || matchesAscii(h, 4, "moov")
						|| matchesAscii(h, 4, "wide") || matchesAscii(h, 4, "mdat")),
						"File content does not match a valid MOV video.");
				yield "video/quicktime";
			}
			case ".webm" -> {
				require(h.length >= 4 && (h[0] & 0xFF) == 0x1A && (h[1] & 0xFF) == 0x45
						&& (h[2] & 0xFF) == 0xDF && (h[3] & 0xFF) == 0xA3,
						"File content does not match a valid WebM media file.");
				yield (declaredMime != null && declaredMime.startsWith("audio/")) ? "audio/webm" : "video/webm";
			}
			case ".mp3" -> {
				require(h.length >= 3 && (matchesAscii(h, 0, "ID3")
						|| ((h[0] & 0xFF) == 0xFF && ((h[1] & 0xE0) == 0xE0))),
						"File content does not match a valid MP3 audio file.");
				yield "audio/mpeg";
			}
			case ".wav" -> {
				require(h.length >= 12 && matchesAscii(h, 0, "RIFF") && matchesAscii(h, 8, "WAVE"),
						"File content does not match a valid WAV audio file.");
				yield "audio/wav";
			}
			case ".ogg" -> {
				require(h.length >= 4 && matchesAscii(h, 0, "OggS"),
						"File content does not match a valid OGG audio file.");
				yield "audio/ogg";
			}
			case ".m4a" -> {
				require(h.length >= 8 && matchesAscii(h, 4, "ftyp"),
						"File content does not match a valid M4A audio file.");
				yield "audio/mp4";
			}
			case ".txt" -> {
				// Reject obvious binary NUL bytes
				for (int i = 0; i < Math.min(h.length, 256); i++) {
					if (h[i] == 0) {
						throw new IllegalArgumentException("Text file contains binary data.");
					}
				}
				yield "text/plain";
			}
			default -> throw new IllegalArgumentException("Unsupported file type.");
		};
	}

	private MessageType classifyType(String ext, String detectedMime) {
		if (detectedMime != null && detectedMime.startsWith("audio/")) {
			return MessageType.AUDIO;
		}
		return switch (ext) {
			case ".jpg", ".jpeg", ".png", ".webp", ".gif" -> MessageType.IMAGE;
			case ".mp4", ".webm", ".mov" -> MessageType.VIDEO;
			case ".mp3", ".wav", ".ogg", ".m4a" -> MessageType.AUDIO;
			default -> MessageType.FILE;
		};
	}

	private static boolean isZip(byte[] h) {
		return h.length >= 4 && h[0] == 'P' && h[1] == 'K'
				&& ((h[2] == 3 && h[3] == 4) || (h[2] == 5 && h[3] == 6) || (h[2] == 7 && h[3] == 8));
	}

	private static boolean isOle(byte[] h) {
		return h.length >= 4
				&& (h[0] & 0xFF) == 0xD0 && (h[1] & 0xFF) == 0xCF
				&& (h[2] & 0xFF) == 0x11 && (h[3] & 0xFF) == 0xE0;
	}

	private static boolean matchesAscii(byte[] h, int offset, String expected) {
		if (h.length < offset + expected.length()) return false;
		for (int i = 0; i < expected.length(); i++) {
			if (h[offset + i] != (byte) expected.charAt(i)) return false;
		}
		return true;
	}

	private static void require(boolean cond, String message) {
		if (!cond) throw new IllegalArgumentException(message);
	}

	private static byte[] readHeader(MultipartFile file, int maxBytes) {
		try (InputStream in = file.getInputStream()) {
			return in.readNBytes(maxBytes);
		} catch (IOException ex) {
			throw new IllegalArgumentException("Unable to read uploaded attachment.");
		}
	}

	private static String sanitizeFilename(String name) {
		String base = (name == null || name.isBlank()) ? "attachment" : name.trim();
		int slash = Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\'));
		if (slash >= 0) base = base.substring(slash + 1);
		base = base.replaceAll("[^a-zA-Z0-9._ -]", "_");
		if (base.length() > 200) {
			String ext = extensionOf(base);
			base = base.substring(0, Math.max(1, 200 - ext.length())) + ext;
		}
		return base.isBlank() ? "attachment" : base;
	}

	private static String extensionOf(String filename) {
		int dot = filename.lastIndexOf('.');
		return dot >= 0 ? filename.substring(dot).toLowerCase(Locale.ROOT) : "";
	}

	private static String normalizeMime(String mime) {
		if (mime == null) return "";
		int semi = mime.indexOf(';');
		String base = semi >= 0 ? mime.substring(0, semi) : mime;
		return base.trim().toLowerCase(Locale.ROOT);
	}

	public record ValidatedAttachment(
			String filename,
			String contentType,
			long sizeBytes,
			MessageType messageType
	) {}
}
