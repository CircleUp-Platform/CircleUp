package com.circleup.chat.controller;

import com.circleup.chat.dto.ChatDtos.ConversationPreferencesRequest;
import com.circleup.chat.dto.ChatDtos.ConversationResponse;
import com.circleup.chat.dto.ChatDtos.CreateDirectConversationRequest;
import com.circleup.chat.dto.ChatDtos.EditMessageRequest;
import com.circleup.chat.dto.ChatDtos.ForwardRequest;
import com.circleup.chat.dto.ChatDtos.MessageInfoResponse;
import com.circleup.chat.dto.ChatDtos.MessagePageResponse;
import com.circleup.chat.dto.ChatDtos.MessageResponse;
import com.circleup.chat.dto.ChatDtos.ParticipantResponse;
import com.circleup.chat.dto.ChatDtos.PresenceResponse;
import com.circleup.chat.dto.ChatDtos.ReactRequest;
import com.circleup.chat.dto.ChatDtos.SendMessageRequest;
import com.circleup.chat.dto.ChatDtos.TypingRequest;
import com.circleup.chat.dto.ChatDtos.UpdateReadPositionRequest;
import com.circleup.chat.dto.ChatDtos.UserSearchResult;
import com.circleup.chat.service.ChatService;
import jakarta.validation.Valid;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/chat")
public class ChatController {

	private final ChatService chatService;

	public ChatController(ChatService chatService) {
		this.chatService = chatService;
	}

	@PostMapping("/conversations/direct")
	public ResponseEntity<ConversationResponse> createOrGetDirect(
			@Valid @RequestBody CreateDirectConversationRequest request,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.getOrCreateDirectConversation(callerId, request.targetUserId()));
	}

	@PostMapping("/conversations/group/{groupId}")
	public ResponseEntity<ConversationResponse> createOrGetGroup(
			@PathVariable UUID groupId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.getOrCreateGroupConversation(callerId, groupId));
	}

	@GetMapping("/conversations")
	public ResponseEntity<List<ConversationResponse>> listMyConversations(Authentication authentication) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.listMyConversations(callerId));
	}

	@GetMapping("/conversations/{conversationId}")
	public ResponseEntity<ConversationResponse> getConversation(
			@PathVariable UUID conversationId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.getConversationDetails(callerId, conversationId));
	}

	@GetMapping("/conversations/{conversationId}/messages")
	public ResponseEntity<MessagePageResponse> getMessages(
			@PathVariable UUID conversationId,
			@RequestParam(defaultValue = "0") int page,
			@RequestParam(defaultValue = "30") int size,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.getMessages(callerId, conversationId, page, size));
	}

	@PostMapping("/conversations/{conversationId}/messages")
	public ResponseEntity<MessageResponse> sendMessage(
			@PathVariable UUID conversationId,
			@Valid @RequestBody SendMessageRequest request,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.status(HttpStatus.CREATED)
				.body(chatService.sendMessage(callerId, conversationId, request));
	}

	@PostMapping(value = "/conversations/{conversationId}/attachments", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<MessageResponse> uploadAttachment(
			@PathVariable UUID conversationId,
			@RequestParam("file") MultipartFile file,
			@RequestParam(value = "caption", required = false) String caption,
			@RequestParam(value = "replyToMessageId", required = false) UUID replyToMessageId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.status(HttpStatus.CREATED)
				.body(chatService.sendAttachmentMessage(callerId, conversationId, file, caption, replyToMessageId));
	}

	@GetMapping("/conversations/{conversationId}/messages/{messageId}/attachment")
	public ResponseEntity<InputStreamResource> downloadAttachment(
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		ChatService.AttachmentDownload download = chatService.openAttachment(callerId, conversationId, messageId);
		ContentDisposition disposition = (download.inlineSafe()
				? ContentDisposition.inline()
				: ContentDisposition.attachment())
				.filename(download.filename(), StandardCharsets.UTF_8)
				.build();
		return ResponseEntity.ok()
				.contentType(MediaType.parseMediaType(download.contentType()))
				.header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
				.header(HttpHeaders.CACHE_CONTROL, "private, no-store")
				.header("X-Content-Type-Options", "nosniff")
				.body(new InputStreamResource(download.stream()));
	}

	@DeleteMapping("/conversations/{conversationId}/messages/{messageId}")
	public ResponseEntity<MessageResponse> deleteMessage(
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.deleteOwnMessage(callerId, conversationId, messageId));
	}

	@PatchMapping("/conversations/{conversationId}/messages/{messageId}")
	public ResponseEntity<MessageResponse> editMessage(
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			@Valid @RequestBody EditMessageRequest request,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.editOwnMessage(callerId, conversationId, messageId, request.content()));
	}

	@PostMapping("/conversations/{conversationId}/messages/{messageId}/hide")
	public ResponseEntity<Void> hideMessageForMe(
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		chatService.hideMessageForMe(callerId, conversationId, messageId);
		return ResponseEntity.noContent().build();
	}

	@PostMapping("/conversations/{conversationId}/messages/{messageId}/reactions")
	public ResponseEntity<MessageResponse> toggleReaction(
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			@Valid @RequestBody ReactRequest request,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.toggleReaction(callerId, conversationId, messageId, request.emoji()));
	}

	@PostMapping("/conversations/{conversationId}/messages/{messageId}/star")
	public ResponseEntity<MessageResponse> toggleStar(
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.toggleStar(callerId, conversationId, messageId));
	}

	@PostMapping("/conversations/{conversationId}/messages/{messageId}/pin")
	public ResponseEntity<MessageResponse> togglePinMessage(
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.togglePinMessage(callerId, conversationId, messageId));
	}

	@GetMapping("/conversations/{conversationId}/messages/{messageId}/info")
	public ResponseEntity<MessageInfoResponse> getMessageInfo(
			@PathVariable UUID conversationId,
			@PathVariable UUID messageId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.getMessageInfo(callerId, conversationId, messageId));
	}

	@PatchMapping("/conversations/{conversationId}/preferences")
	public ResponseEntity<ConversationResponse> updatePreferences(
			@PathVariable UUID conversationId,
			@RequestBody ConversationPreferencesRequest request,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.updatePreferences(callerId, conversationId, request));
	}

	@PostMapping("/messages/forward")
	public ResponseEntity<List<MessageResponse>> forwardMessages(
			@Valid @RequestBody ForwardRequest request,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.status(HttpStatus.CREATED).body(chatService.forwardMessages(callerId, request));
	}

	@GetMapping("/conversations/{conversationId}/messages/search")
	public ResponseEntity<List<MessageResponse>> searchMessages(
			@PathVariable UUID conversationId,
			@RequestParam("q") String query,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.searchMessages(callerId, conversationId, query));
	}

	@GetMapping("/conversations/{conversationId}/attachments")
	public ResponseEntity<List<MessageResponse>> listSharedAttachments(
			@PathVariable UUID conversationId,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.listSharedAttachments(callerId, conversationId));
	}

	@PutMapping("/conversations/{conversationId}/read")
	public ResponseEntity<ParticipantResponse> updateReadPosition(
			@PathVariable UUID conversationId,
			@Valid @RequestBody UpdateReadPositionRequest request,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.updateReadPosition(callerId, conversationId, request.lastReadMessageId()));
	}

	@PostMapping("/conversations/{conversationId}/typing")
	public ResponseEntity<Void> publishTyping(
			@PathVariable UUID conversationId,
			@RequestBody TypingRequest request,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		chatService.publishTyping(callerId, conversationId, request != null && request.typing());
		return ResponseEntity.noContent().build();
	}

	@PostMapping("/presence/heartbeat")
	public ResponseEntity<Void> heartbeatPresence(Authentication authentication) {
		UUID callerId = extractUserId(authentication);
		chatService.heartbeatPresence(callerId);
		return ResponseEntity.noContent().build();
	}

	@GetMapping("/presence")
	public ResponseEntity<PresenceResponse> getPresence(
			@RequestParam(name = "userIds", required = false) List<UUID> userIds,
			Authentication authentication
	) {
		UUID callerId = extractUserId(authentication);
		return ResponseEntity.ok(chatService.getPresenceForCaller(callerId, userIds));
	}

	@GetMapping("/users/search")
	public ResponseEntity<List<UserSearchResult>> searchUsers(
			@RequestParam("q") String query,
			@RequestParam(defaultValue = "10") int limit
	) {
		return ResponseEntity.ok(chatService.searchUsers(query, limit));
	}

	private static UUID extractUserId(Authentication authentication) {
		if (authentication == null || authentication.getName() == null || authentication.getName().isBlank()) {
			throw new InsufficientAuthenticationException("Authenticated user identity is missing.");
		}
		try {
			return UUID.fromString(authentication.getName());
		} catch (IllegalArgumentException ex) {
			throw new InsufficientAuthenticationException("Authenticated user subject must be a valid UUID.");
		}
	}
}
