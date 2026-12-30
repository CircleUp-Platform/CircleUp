package com.circleup.call.controller;

import com.circleup.call.dto.CallHistoryPageResponse;
import com.circleup.call.dto.CallJoinResponse;
import com.circleup.call.dto.CallParticipantResponse;
import com.circleup.call.dto.CallSessionResponse;
import com.circleup.call.dto.IncomingCallResponse;
import com.circleup.call.dto.StartCallRequest;
import com.circleup.call.service.CallService;
import com.circleup.call.signaling.CallSignalingService;
import jakarta.validation.Valid;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/calls")
public class CallController {

	private final CallService callService;
	private final CallSignalingService signalingService;

	public CallController(CallService callService) {
		this(callService, (CallSignalingService) null);
	}

	@Autowired
	public CallController(CallService callService, ObjectProvider<CallSignalingService> signalingProvider) {
		this(callService, signalingProvider != null ? signalingProvider.getIfAvailable() : null);
	}

	CallController(CallService callService, CallSignalingService signalingService) {
		this.callService = callService;
		this.signalingService = signalingService;
	}

	@GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
	public SseEmitter subscribeCallEvents(Authentication authentication) {
		UUID actorId = UUID.fromString(authentication.getName());
		if (signalingService == null) {
			throw new IllegalStateException("Call signaling service is unavailable.");
		}
		return signalingService.subscribe(actorId);
	}

	@GetMapping("/history")
	public ResponseEntity<CallHistoryPageResponse> getCallHistory(
			@org.springframework.web.bind.annotation.RequestParam(name = "page", defaultValue = "0") int page,
			@org.springframework.web.bind.annotation.RequestParam(name = "size", defaultValue = "20") int size,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.getCallHistory(actorId, page, size));
	}

	@GetMapping("/incoming")
	public ResponseEntity<List<IncomingCallResponse>> getIncomingCalls(Authentication authentication) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.getIncomingCalls(actorId));
	}

	@PostMapping("/{callId}/accept")
	public ResponseEntity<CallJoinResponse> acceptCall(
			@PathVariable UUID callId,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.acceptCall(actorId, callId));
	}

	@PostMapping("/{callId}/decline")
	public ResponseEntity<CallParticipantResponse> declineCall(
			@PathVariable UUID callId,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.declineCall(actorId, callId));
	}

	@PostMapping
	public ResponseEntity<CallJoinResponse> startCall(
			@Valid @RequestBody StartCallRequest request,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.status(HttpStatus.CREATED).body(callService.startCall(actorId, request));
	}

	@PostMapping("/{callId}/join")
	public ResponseEntity<CallJoinResponse> joinCall(
			@PathVariable UUID callId,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.joinCall(actorId, callId));
	}

	@PostMapping("/{callId}/leave")
	public ResponseEntity<CallParticipantResponse> leaveCall(
			@PathVariable UUID callId,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.leaveCall(actorId, callId));
	}

	@PostMapping("/{callId}/end")
	public ResponseEntity<CallSessionResponse> endCall(
			@PathVariable UUID callId,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.endCall(actorId, callId));
	}

	@GetMapping("/{callId}")
	public ResponseEntity<CallSessionResponse> getCall(
			@PathVariable UUID callId,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.getCall(actorId, callId));
	}

	@GetMapping("/groups/{groupId}")
	public ResponseEntity<List<CallSessionResponse>> listGroupCalls(
			@PathVariable UUID groupId,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.listGroupCalls(actorId, groupId));
	}

	@GetMapping("/conversations/{conversationId}")
	public ResponseEntity<List<CallSessionResponse>> listConversationCalls(
			@PathVariable UUID conversationId,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		return ResponseEntity.ok(callService.listConversationCalls(actorId, conversationId));
	}

	@GetMapping("/groups/{groupId}/events/{eventId}")
	public ResponseEntity<CallSessionResponse> getEventCall(
			@PathVariable UUID groupId,
			@PathVariable UUID eventId,
			Authentication authentication
	) {
		UUID actorId = UUID.fromString(authentication.getName());
		CallSessionResponse response = callService.getEventCall(actorId, groupId, eventId);
		if (response == null) {
			return ResponseEntity.noContent().build();
		}
		return ResponseEntity.ok(response);
	}
}
