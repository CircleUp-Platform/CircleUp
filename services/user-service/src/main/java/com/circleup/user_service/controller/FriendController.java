package com.circleup.user_service.controller;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.circleup.user_service.dto.FriendRequestResponseDTO;
import com.circleup.user_service.dto.FriendSummaryDTO;
import com.circleup.user_service.dto.FriendshipCheckResponseDTO;
import com.circleup.user_service.dto.FriendshipStatusResponseDTO;
import com.circleup.user_service.dto.SendFriendRequestDTO;
import com.circleup.user_service.security.JwtClaimsValidator;
import com.circleup.user_service.service.FriendService;

import jakarta.validation.Valid;

/**
 * REST boundary for friend requests and mutual friendships.
 *
 * Caller identity is always derived solely from the verified Bearer JWT {@code sub}
 * claim, never from request bodies or query parameters.
 */
@RestController
@RequestMapping("/api/users/friends")
public class FriendController {

    private final FriendService friendService;

    public FriendController(FriendService friendService) {
        this.friendService = friendService;
    }

    @PostMapping("/requests")
    public ResponseEntity<FriendRequestResponseDTO> sendFriendRequest(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody SendFriendRequestDTO request) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        FriendRequestResponseDTO created = friendService.sendFriendRequest(callerUserId, request.recipientUserId());
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/requests/received")
    public List<FriendRequestResponseDTO> listReceivedRequests(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        return friendService.listReceivedRequests(callerUserId, page, size);
    }

    @GetMapping("/requests/sent")
    public List<FriendRequestResponseDTO> listSentRequests(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        return friendService.listSentRequests(callerUserId, page, size);
    }

    @PostMapping("/requests/{requestId}/accept")
    public FriendRequestResponseDTO acceptFriendRequest(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String requestId) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        return friendService.acceptFriendRequest(callerUserId, requestId);
    }

    @PostMapping("/requests/{requestId}/reject")
    public FriendRequestResponseDTO rejectFriendRequest(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String requestId) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        return friendService.rejectFriendRequest(callerUserId, requestId);
    }

    @DeleteMapping("/requests/{requestId}")
    public ResponseEntity<Void> cancelFriendRequest(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String requestId) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        friendService.cancelFriendRequest(callerUserId, requestId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping
    public List<FriendSummaryDTO> listFriends(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        return friendService.listFriends(callerUserId, page, size);
    }

    @GetMapping("/{userId}/status")
    public FriendshipStatusResponseDTO getFriendshipStatus(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String userId) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        return friendService.getFriendshipStatus(callerUserId, userId);
    }

    @GetMapping("/{userId}/check")
    public FriendshipCheckResponseDTO checkFriendship(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String userId) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        return friendService.checkAcceptedFriendship(callerUserId, userId);
    }

    @DeleteMapping("/{userId}")
    public ResponseEntity<Void> unfriend(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String userId) {
        String callerUserId = JwtClaimsValidator.canonicalUuid(jwt.getSubject());
        friendService.unfriend(callerUserId, userId);
        return ResponseEntity.noContent().build();
    }
}
