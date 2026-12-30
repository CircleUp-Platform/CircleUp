package com.circleup.user_service.controller;

import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import com.circleup.user_service.dto.AcceptInviteResponseDTO;
import com.circleup.user_service.dto.BlockedUserDTO;
import com.circleup.user_service.dto.FavoriteToggleResponseDTO;
import com.circleup.user_service.dto.FriendInviteLinkDTO;
import com.circleup.user_service.dto.FriendRequestResponseDTO;
import com.circleup.user_service.dto.FriendSummaryDTO;
import com.circleup.user_service.dto.FriendshipCheckResponseDTO;
import com.circleup.user_service.dto.FriendshipStatusResponseDTO;
import com.circleup.user_service.dto.UserSearchResultDTO;
import com.circleup.user_service.entity.FriendRequestStatus;
import com.circleup.user_service.entity.FriendshipStatus;
import com.circleup.user_service.exception.FriendRequestConflictException;
import com.circleup.user_service.service.FriendService;
import com.circleup.user_service.web.GlobalExceptionHandler;

@WebMvcTest(FriendController.class)
@Import(GlobalExceptionHandler.class)
class FriendControllerTest {

    private static final String CALLER = "11111111-1111-1111-1111-111111111111";
    private static final String OTHER = "22222222-2222-2222-2222-222222222222";
    private static final String REQ_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    private static final Instant NOW = Instant.parse("2026-12-29T07:00:00Z");

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private FriendService friendService;

    @MockitoBean
    private JwtDecoder jwtDecoder;

    private FriendRequestResponseDTO sampleRequest(FriendRequestStatus status) {
        return new FriendRequestResponseDTO(
                REQ_ID, CALLER, OTHER, status, NOW, NOW, status == FriendRequestStatus.PENDING ? null : NOW,
                new UserSearchResultDTO(OTHER, "Bob", "bob@test.local", null));
    }

    @Test
    void unauthenticatedRequestReturns401() throws Exception {
        mockMvc.perform(get("/api/users/friends"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void sendFriendRequestReturns201UsingJwtSubject() throws Exception {
        when(friendService.sendFriendRequest(CALLER, OTHER)).thenReturn(sampleRequest(FriendRequestStatus.PENDING));

        mockMvc.perform(post("/api/users/friends/requests")
                        .with(jwt().jwt(j -> j.subject(CALLER)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"recipientUserId\":\"" + OTHER + "\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.requestId").value(REQ_ID))
                .andExpect(jsonPath("$.status").value("PENDING"));

        verify(friendService).sendFriendRequest(CALLER, OTHER);
    }

    @Test
    void sendFriendRequestValidatesBody() throws Exception {
        mockMvc.perform(post("/api/users/friends/requests")
                        .with(jwt().jwt(j -> j.subject(CALLER)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"recipientUserId\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    void sendFriendRequestMapsConflictError() throws Exception {
        when(friendService.sendFriendRequest(CALLER, OTHER))
                .thenThrow(new FriendRequestConflictException("FRIEND_REQUEST_ALREADY_RECEIVED", "Already received."));

        mockMvc.perform(post("/api/users/friends/requests")
                        .with(jwt().jwt(j -> j.subject(CALLER)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"recipientUserId\":\"" + OTHER + "\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("FRIEND_REQUEST_ALREADY_RECEIVED"));
    }

    @Test
    void listReceivedAndSentReturn200() throws Exception {
        when(friendService.listReceivedRequests(CALLER, 0, 20))
                .thenReturn(List.of(sampleRequest(FriendRequestStatus.PENDING)));
        when(friendService.listSentRequests(CALLER, 0, 20))
                .thenReturn(List.of(sampleRequest(FriendRequestStatus.PENDING)));

        mockMvc.perform(get("/api/users/friends/requests/received")
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].requestId").value(REQ_ID));

        mockMvc.perform(get("/api/users/friends/requests/sent")
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].requestId").value(REQ_ID));
    }

    @Test
    void acceptRejectAndCancelReturnExpectedStatuses() throws Exception {
        when(friendService.acceptFriendRequest(CALLER, REQ_ID))
                .thenReturn(sampleRequest(FriendRequestStatus.ACCEPTED));
        when(friendService.rejectFriendRequest(CALLER, REQ_ID))
                .thenReturn(sampleRequest(FriendRequestStatus.REJECTED));
        doNothing().when(friendService).cancelFriendRequest(CALLER, REQ_ID);

        mockMvc.perform(post("/api/users/friends/requests/{id}/accept", REQ_ID)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACCEPTED"));

        mockMvc.perform(post("/api/users/friends/requests/{id}/reject", REQ_ID)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"));

        mockMvc.perform(delete("/api/users/friends/requests/{id}", REQ_ID)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isNoContent());
    }

    @Test
    void unauthorizedActionReturns403() throws Exception {
        doThrow(new AccessDeniedException("Only the recipient can accept a friend request."))
                .when(friendService).acceptFriendRequest(CALLER, REQ_ID);

        mockMvc.perform(post("/api/users/friends/requests/{id}/accept", REQ_ID)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    void friendsListStatusCheckAndUnfriendWork() throws Exception {
        when(friendService.listFriends(CALLER, 0, 20))
                .thenReturn(List.of(new FriendSummaryDTO(OTHER, "Bob", "bob@test.local", null, NOW)));
        when(friendService.getFriendshipStatus(CALLER, OTHER))
                .thenReturn(new FriendshipStatusResponseDTO(OTHER, FriendshipStatus.FRIENDS, null));
        when(friendService.checkAcceptedFriendship(CALLER, OTHER))
                .thenReturn(new FriendshipCheckResponseDTO(CALLER, OTHER, true, "FRIENDS"));
        doNothing().when(friendService).unfriend(CALLER, OTHER);

        mockMvc.perform(get("/api/users/friends")
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].userId").value(OTHER));

        mockMvc.perform(get("/api/users/friends/{userId}/status", OTHER)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FRIENDS"));

        mockMvc.perform(get("/api/users/friends/{userId}/check", OTHER)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.areFriends").value(true));

        mockMvc.perform(delete("/api/users/friends/{userId}", OTHER)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isNoContent());

        // Ensure UUID lookup remains unambiguous on /api/users/friends
        verify(friendService).unfriend(CALLER, OTHER);
        UUID.fromString(OTHER);
    }

    @Test
    void blockInviteAndFavoriteEndpointsUseJwtSubject() throws Exception {
        when(friendService.listBlockedUsers(CALLER))
                .thenReturn(List.of(new BlockedUserDTO(OTHER, "Bob", null, NOW)));
        when(friendService.createInviteLink(CALLER, 24))
                .thenReturn(new FriendInviteLinkDTO(REQ_ID, "invite-token", NOW, false, NOW));
        when(friendService.listInviteLinks(CALLER))
                .thenReturn(List.of(new FriendInviteLinkDTO(REQ_ID, null, NOW, false, NOW)));
        when(friendService.acceptInviteLink(CALLER, "invite-token"))
                .thenReturn(new AcceptInviteResponseDTO(OTHER, "Bob", "REQUEST_SENT", REQ_ID));
        when(friendService.setFavorite(CALLER, OTHER, true))
                .thenReturn(new FavoriteToggleResponseDTO(OTHER, true));

        mockMvc.perform(get("/api/users/friends/blocks")
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].userId").value(OTHER));

        mockMvc.perform(post("/api/users/friends/blocks/{userId}", OTHER)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isNoContent());

        mockMvc.perform(delete("/api/users/friends/blocks/{userId}", OTHER)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isNoContent());

        mockMvc.perform(post("/api/users/friends/invites")
                        .with(jwt().jwt(j -> j.subject(CALLER)))
                        .param("ttlHours", "24"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.token").value("invite-token"));

        mockMvc.perform(get("/api/users/friends/invites")
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].token").doesNotExist());

        mockMvc.perform(delete("/api/users/friends/invites/{inviteId}", REQ_ID)
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isNoContent());

        mockMvc.perform(post("/api/users/friends/invites/{token}/accept", "invite-token")
                        .with(jwt().jwt(j -> j.subject(CALLER))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REQUEST_SENT"));

        mockMvc.perform(put("/api/users/friends/{userId}/favorite", OTHER)
                        .with(jwt().jwt(j -> j.subject(CALLER)))
                        .param("favorite", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(true));
    }
}
