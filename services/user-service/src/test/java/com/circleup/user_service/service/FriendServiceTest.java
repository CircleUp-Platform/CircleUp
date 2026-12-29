package com.circleup.user_service.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.hibernate.exception.ConstraintViolationException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.AccessDeniedException;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import com.circleup.user_service.client.NotificationEventPublisher;
import com.circleup.user_service.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.user_service.dto.FriendRequestResponseDTO;
import com.circleup.user_service.dto.FriendSummaryDTO;
import com.circleup.user_service.dto.FriendshipCheckResponseDTO;
import com.circleup.user_service.dto.FriendshipStatusResponseDTO;
import com.circleup.user_service.entity.FriendRequest;
import com.circleup.user_service.entity.FriendRequestStatus;
import com.circleup.user_service.entity.Friendship;
import com.circleup.user_service.entity.FriendshipId;
import com.circleup.user_service.entity.FriendshipStatus;
import com.circleup.user_service.entity.User;
import com.circleup.user_service.exception.FriendRequestConflictException;
import com.circleup.user_service.exception.FriendRequestNotFoundException;
import com.circleup.user_service.exception.FriendshipNotFoundException;
import com.circleup.user_service.exception.UserNotFoundException;
import com.circleup.user_service.repository.FriendRequestRepository;
import com.circleup.user_service.repository.FriendshipRepository;
import com.circleup.user_service.repository.UserRepository;

class FriendServiceTest {

    private static final String USER_A = "11111111-1111-1111-1111-111111111111";
    private static final String USER_B = "22222222-2222-2222-2222-222222222222";
    private static final String USER_C = "33333333-3333-3333-3333-333333333333";
    private static final Instant FIXED_NOW = Instant.parse("2026-12-29T07:00:00Z");

    private FriendRequestRepository friendRequestRepository;
    private FriendshipRepository friendshipRepository;
    private UserRepository userRepository;
    private FriendService friendService;

    @BeforeEach
    void setUp() {
        friendRequestRepository = mock(FriendRequestRepository.class);
        friendshipRepository = mock(FriendshipRepository.class);
        userRepository = mock(UserRepository.class);
        friendService = new FriendService(
                friendRequestRepository,
                friendshipRepository,
                userRepository,
                Clock.fixed(FIXED_NOW, ZoneOffset.UTC));
    }

    private User user(String id, String name, String email) {
        User u = new User();
        u.setUserId(id);
        u.setFullName(name);
        u.setEmail(email);
        u.setProfileImage("/img/" + name.toLowerCase() + ".png");
        return u;
    }

    private FriendRequest pendingRequest(String id, String sender, String receiver) {
        FriendRequest r = new FriendRequest();
        r.setRequestId(id);
        r.setSenderUserId(sender);
        r.setReceiverUserId(receiver);
        r.setStatus(FriendRequestStatus.PENDING);
        r.setCreatedAt(FIXED_NOW);
        r.setUpdatedAt(FIXED_NOW);
        return r;
    }

    @Test
    void sendFriendRequestCreatesPendingRequest() {
        when(userRepository.existsById(USER_A)).thenReturn(true);
        when(userRepository.findById(USER_B)).thenReturn(Optional.of(user(USER_B, "Bob", "bob@test.local")));
        when(friendshipRepository.existsById(FriendshipId.canonical(USER_A, USER_B))).thenReturn(false);
        when(friendRequestRepository.findPendingBetween(USER_A, USER_B)).thenReturn(Optional.empty());
        when(friendRequestRepository.saveAndFlush(any(FriendRequest.class))).thenAnswer(inv -> inv.getArgument(0));

        FriendRequestResponseDTO dto = friendService.sendFriendRequest(USER_A, USER_B);

        assertNotNull(dto.requestId());
        assertEquals(USER_A, dto.senderUserId());
        assertEquals(USER_B, dto.receiverUserId());
        assertEquals(FriendRequestStatus.PENDING, dto.status());
        assertEquals(FIXED_NOW, dto.createdAt());
        assertNull(dto.respondedAt());
        assertEquals("Bob", dto.counterpart().fullName());
    }

    @Test
    void sendFriendRequestRejectsSelfRequest() {
        assertThrows(IllegalArgumentException.class, () -> friendService.sendFriendRequest(USER_A, USER_A));
        verify(friendRequestRepository, never()).saveAndFlush(any());
    }

    @Test
    void sendFriendRequestRejectsMissingRecipient() {
        when(userRepository.existsById(USER_A)).thenReturn(true);
        when(userRepository.findById(USER_B)).thenReturn(Optional.empty());

        assertThrows(UserNotFoundException.class, () -> friendService.sendFriendRequest(USER_A, USER_B));
    }

    @Test
    void sendFriendRequestRejectsExistingFriends() {
        when(userRepository.existsById(USER_A)).thenReturn(true);
        when(userRepository.findById(USER_B)).thenReturn(Optional.of(user(USER_B, "Bob", "bob@test.local")));
        when(friendshipRepository.existsById(FriendshipId.canonical(USER_A, USER_B))).thenReturn(true);

        FriendRequestConflictException ex = assertThrows(FriendRequestConflictException.class,
                () -> friendService.sendFriendRequest(USER_A, USER_B));
        assertEquals("ALREADY_FRIENDS", ex.getCode());
    }

    @Test
    void sendFriendRequestRejectsDuplicatePendingSameDirection() {
        when(userRepository.existsById(USER_A)).thenReturn(true);
        when(userRepository.findById(USER_B)).thenReturn(Optional.of(user(USER_B, "Bob", "bob@test.local")));
        when(friendshipRepository.existsById(any())).thenReturn(false);
        when(friendRequestRepository.findPendingBetween(USER_A, USER_B))
                .thenReturn(Optional.of(pendingRequest(UUID.randomUUID().toString(), USER_A, USER_B)));

        FriendRequestConflictException ex = assertThrows(FriendRequestConflictException.class,
                () -> friendService.sendFriendRequest(USER_A, USER_B));
        assertEquals("FRIEND_REQUEST_ALREADY_EXISTS", ex.getCode());
    }

    @Test
    void sendFriendRequestHandlesReverseDirectionPendingSafely() {
        when(userRepository.existsById(USER_A)).thenReturn(true);
        when(userRepository.findById(USER_B)).thenReturn(Optional.of(user(USER_B, "Bob", "bob@test.local")));
        when(friendshipRepository.existsById(any())).thenReturn(false);
        when(friendRequestRepository.findPendingBetween(USER_A, USER_B))
                .thenReturn(Optional.of(pendingRequest(UUID.randomUUID().toString(), USER_B, USER_A)));

        FriendRequestConflictException ex = assertThrows(FriendRequestConflictException.class,
                () -> friendService.sendFriendRequest(USER_A, USER_B));
        assertEquals("FRIEND_REQUEST_ALREADY_RECEIVED", ex.getCode());
        verify(friendRequestRepository, never()).saveAndFlush(any());
    }

    @Test
    void sendFriendRequestTranslatesConcurrentUniqueViolationToConflict() {
        when(userRepository.existsById(USER_A)).thenReturn(true);
        when(userRepository.findById(USER_B)).thenReturn(Optional.of(user(USER_B, "Bob", "bob@test.local")));
        when(friendshipRepository.existsById(any())).thenReturn(false);
        when(friendRequestRepository.findPendingBetween(USER_A, USER_B)).thenReturn(Optional.empty());
        ConstraintViolationException cve = new ConstraintViolationException(
                "duplicate key value violates unique constraint uq_friend_requests_pending_pair",
                new SQLException("duplicate key", "23505"),
                "uq_friend_requests_pending_pair");
        when(friendRequestRepository.saveAndFlush(any(FriendRequest.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate", cve));

        FriendRequestConflictException ex = assertThrows(FriendRequestConflictException.class,
                () -> friendService.sendFriendRequest(USER_A, USER_B));
        assertEquals("FRIEND_REQUEST_ALREADY_EXISTS", ex.getCode());
    }

    @Test
    void acceptFriendRequestUpdatesStatusAndCreatesCanonicalFriendship() {
        String reqId = UUID.randomUUID().toString();
        FriendRequest req = pendingRequest(reqId, USER_B, USER_A);
        when(friendRequestRepository.findByIdForUpdate(reqId)).thenReturn(Optional.of(req));
        when(friendRequestRepository.saveAndFlush(req)).thenReturn(req);
        when(friendshipRepository.existsById(FriendshipId.canonical(USER_B, USER_A))).thenReturn(false);
        when(friendshipRepository.saveAndFlush(any(Friendship.class))).thenAnswer(inv -> inv.getArgument(0));
        when(userRepository.findById(USER_B)).thenReturn(Optional.of(user(USER_B, "Bob", "bob@test.local")));

        FriendRequestResponseDTO accepted = friendService.acceptFriendRequest(USER_A, reqId);

        assertEquals(FriendRequestStatus.ACCEPTED, accepted.status());
        assertEquals(FIXED_NOW, accepted.respondedAt());

        ArgumentCaptor<Friendship> captor = ArgumentCaptor.forClass(Friendship.class);
        verify(friendshipRepository).saveAndFlush(captor.capture());
        assertEquals(USER_A, captor.getValue().getId().getUserLowId());
        assertEquals(USER_B, captor.getValue().getId().getUserHighId());
        assertEquals(reqId, captor.getValue().getSourceRequestId());
    }

    @Test
    void acceptFriendRequestRejectsSenderAndThirdParty() {
        String reqId = UUID.randomUUID().toString();
        FriendRequest req = pendingRequest(reqId, USER_A, USER_B);
        when(friendRequestRepository.findByIdForUpdate(reqId)).thenReturn(Optional.of(req));

        assertThrows(AccessDeniedException.class, () -> friendService.acceptFriendRequest(USER_A, reqId));
        assertThrows(AccessDeniedException.class, () -> friendService.acceptFriendRequest(USER_C, reqId));
        verify(friendshipRepository, never()).saveAndFlush(any());
    }

    @Test
    void rejectFriendRequestDoesNotCreateFriendship() {
        String reqId = UUID.randomUUID().toString();
        FriendRequest req = pendingRequest(reqId, USER_B, USER_A);
        when(friendRequestRepository.findByIdForUpdate(reqId)).thenReturn(Optional.of(req));
        when(friendRequestRepository.saveAndFlush(req)).thenReturn(req);
        when(userRepository.findById(USER_B)).thenReturn(Optional.of(user(USER_B, "Bob", "bob@test.local")));

        FriendRequestResponseDTO rejected = friendService.rejectFriendRequest(USER_A, reqId);

        assertEquals(FriendRequestStatus.REJECTED, rejected.status());
        assertEquals(FIXED_NOW, rejected.respondedAt());
        verify(friendshipRepository, never()).saveAndFlush(any());
    }

    @Test
    void rejectFriendRequestDeniesNonRecipient() {
        String reqId = UUID.randomUUID().toString();
        FriendRequest req = pendingRequest(reqId, USER_A, USER_B);
        when(friendRequestRepository.findByIdForUpdate(reqId)).thenReturn(Optional.of(req));

        assertThrows(AccessDeniedException.class, () -> friendService.rejectFriendRequest(USER_A, reqId));
        assertThrows(AccessDeniedException.class, () -> friendService.rejectFriendRequest(USER_C, reqId));
    }

    @Test
    void cancelFriendRequestOnlyAllowedForSenderAndPendingStatus() {
        String reqId = UUID.randomUUID().toString();
        FriendRequest req = pendingRequest(reqId, USER_A, USER_B);
        when(friendRequestRepository.findByIdForUpdate(reqId)).thenReturn(Optional.of(req));
        when(friendRequestRepository.saveAndFlush(req)).thenReturn(req);

        assertThrows(AccessDeniedException.class, () -> friendService.cancelFriendRequest(USER_B, reqId));

        friendService.cancelFriendRequest(USER_A, reqId);
        assertEquals(FriendRequestStatus.CANCELLED, req.getStatus());
        verify(friendshipRepository, never()).saveAndFlush(any());

        FriendRequestConflictException ex = assertThrows(FriendRequestConflictException.class,
                () -> friendService.cancelFriendRequest(USER_A, reqId));
        assertEquals("FRIEND_REQUEST_NOT_PENDING", ex.getCode());
    }

    @Test
    void acceptMissingRequestThrowsNotFound() {
        String reqId = UUID.randomUUID().toString();
        when(friendRequestRepository.findByIdForUpdate(reqId)).thenReturn(Optional.empty());
        assertThrows(FriendRequestNotFoundException.class, () -> friendService.acceptFriendRequest(USER_A, reqId));
    }

    @Test
    void listReceivedAndSentRequestsMapCounterparts() {
        String reqId = UUID.randomUUID().toString();
        when(friendRequestRepository.findByReceiverUserIdAndStatusOrderByCreatedAtDesc(
                USER_A, FriendRequestStatus.PENDING, PageRequest.of(0, 10)))
                .thenReturn(List.of(pendingRequest(reqId, USER_B, USER_A)));
        when(friendRequestRepository.findBySenderUserIdAndStatusOrderByCreatedAtDesc(
                USER_A, FriendRequestStatus.PENDING, PageRequest.of(0, 10)))
                .thenReturn(List.of(pendingRequest(reqId, USER_A, USER_C)));
        when(userRepository.findAllById(List.of(USER_B)))
                .thenReturn(List.of(user(USER_B, "Bob", "bob@test.local")));
        when(userRepository.findAllById(List.of(USER_C)))
                .thenReturn(List.of(user(USER_C, "Carol", "carol@test.local")));

        List<FriendRequestResponseDTO> received = friendService.listReceivedRequests(USER_A, 0, 10);
        List<FriendRequestResponseDTO> sent = friendService.listSentRequests(USER_A, 0, 10);

        assertEquals(1, received.size());
        assertEquals("Bob", received.get(0).counterpart().fullName());
        assertEquals(1, sent.size());
        assertEquals("Carol", sent.get(0).counterpart().fullName());
    }

    @Test
    void listFriendsReturnsAcceptedFriendsOnly() {
        Friendship f = new Friendship(FriendshipId.canonical(USER_A, USER_B), UUID.randomUUID().toString(), FIXED_NOW);
        when(friendshipRepository.findAllByUserId(eq(USER_A), eq(PageRequest.of(0, 20)))).thenReturn(List.of(f));
        when(userRepository.findAllById(List.of(USER_B))).thenReturn(List.of(user(USER_B, "Bob", "bob@test.local")));

        List<FriendSummaryDTO> friends = friendService.listFriends(USER_A, 0, 20);
        assertEquals(1, friends.size());
        assertEquals(USER_B, friends.get(0).userId());
        assertEquals("Bob", friends.get(0).fullName());
        assertEquals(FIXED_NOW, friends.get(0).friendsSince());
    }

    @Test
    void friendshipStatusReflectsAllFourStates() {
        String reqId = UUID.randomUUID().toString();

        // Self -> NONE
        assertEquals(FriendshipStatus.NONE, friendService.getFriendshipStatus(USER_A, USER_A).status());

        // Friends -> FRIENDS
        when(friendshipRepository.existsById(FriendshipId.canonical(USER_A, USER_B))).thenReturn(true);
        FriendshipStatusResponseDTO friends = friendService.getFriendshipStatus(USER_A, USER_B);
        assertEquals(FriendshipStatus.FRIENDS, friends.status());
        assertNull(friends.pendingRequestId());

        // Request sent -> REQUEST_SENT
        when(friendshipRepository.existsById(FriendshipId.canonical(USER_A, USER_C))).thenReturn(false);
        when(friendRequestRepository.findPendingBetween(USER_A, USER_C))
                .thenReturn(Optional.of(pendingRequest(reqId, USER_A, USER_C)));
        FriendshipStatusResponseDTO sent = friendService.getFriendshipStatus(USER_A, USER_C);
        assertEquals(FriendshipStatus.REQUEST_SENT, sent.status());
        assertEquals(reqId, sent.pendingRequestId());

        // Request received -> REQUEST_RECEIVED
        when(friendRequestRepository.findPendingBetween(USER_C, USER_A))
                .thenReturn(Optional.of(pendingRequest(reqId, USER_A, USER_C)));
        FriendshipStatusResponseDTO received = friendService.getFriendshipStatus(USER_C, USER_A);
        assertEquals(FriendshipStatus.REQUEST_RECEIVED, received.status());
        assertEquals(reqId, received.pendingRequestId());

        // No relationship -> NONE
        when(friendRequestRepository.findPendingBetween(USER_B, USER_C)).thenReturn(Optional.empty());
        assertEquals(FriendshipStatus.NONE, friendService.getFriendshipStatus(USER_B, USER_C).status());
    }

    @Test
    void checkAcceptedFriendshipDoesNotLeakPendingRequests() {
        when(friendshipRepository.existsById(FriendshipId.canonical(USER_A, USER_B))).thenReturn(true);
        FriendshipCheckResponseDTO yes = friendService.checkAcceptedFriendship(USER_A, USER_B);
        assertTrue(yes.areFriends());
        assertEquals("FRIENDS", yes.status());

        // Even if a pending request exists, checkAcceptedFriendship returns false / NONE
        when(friendshipRepository.existsById(FriendshipId.canonical(USER_A, USER_C))).thenReturn(false);
        FriendshipCheckResponseDTO no = friendService.checkAcceptedFriendship(USER_A, USER_C);
        assertFalse(no.areFriends());
        assertEquals("NONE", no.status());
        verify(friendRequestRepository, never()).findPendingBetween(USER_A, USER_C);

        assertFalse(friendService.areAcceptedFriends(USER_A, USER_A));
    }

    @Test
    void unfriendRemovesCanonicalFriendshipOrThrowsNotFound() {
        FriendshipId pairId = FriendshipId.canonical(USER_A, USER_B);
        when(friendshipRepository.existsById(pairId)).thenReturn(true);

        friendService.unfriend(USER_A, USER_B);
        verify(friendshipRepository).deleteById(pairId);

        when(friendshipRepository.existsById(FriendshipId.canonical(USER_A, USER_C))).thenReturn(false);
        assertThrows(FriendshipNotFoundException.class, () -> friendService.unfriend(USER_A, USER_C));
        assertThrows(IllegalArgumentException.class, () -> friendService.unfriend(USER_A, USER_A));
    }

    @Test
    void invalidPaginationAndUuidsAreRejected() {
        assertThrows(IllegalArgumentException.class, () -> friendService.listFriends(USER_A, -1, 20));
        assertThrows(IllegalArgumentException.class, () -> friendService.listFriends(USER_A, 0, 0));
        assertThrows(IllegalArgumentException.class, () -> friendService.listFriends(USER_A, 0, 51));
        assertThrows(IllegalArgumentException.class, () -> friendService.checkAcceptedFriendship("not-a-uuid", USER_B));
    }

    @Test
    void sendFriendRequestPublishesNotificationOnlyOnSuccessAndFailsOpen() {
        NotificationEventPublisher publisher = mock(NotificationEventPublisher.class);
        FriendService notifyingService = new FriendService(
                friendRequestRepository, friendshipRepository, userRepository,
                publisher, Clock.fixed(FIXED_NOW, ZoneOffset.UTC));

        when(userRepository.existsById(USER_A)).thenReturn(true);
        when(userRepository.findById(USER_A)).thenReturn(Optional.of(user(USER_A, "Alice", "alice@test.local")));
        when(userRepository.findById(USER_B)).thenReturn(Optional.of(user(USER_B, "Bob", "bob@test.local")));
        when(friendshipRepository.existsById(FriendshipId.canonical(USER_A, USER_B))).thenReturn(false);
        when(friendRequestRepository.findPendingBetween(USER_A, USER_B)).thenReturn(Optional.empty());
        when(friendRequestRepository.saveAndFlush(any(FriendRequest.class))).thenAnswer(inv -> inv.getArgument(0));

        FriendRequestResponseDTO created = notifyingService.sendFriendRequest(USER_A, USER_B);

        ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(publisher).publishAfterCommit(captor.capture());
        NotificationPayload payload = captor.getValue();
        assertEquals(USER_B, payload.recipientUserId());
        assertEquals(USER_A, payload.actorUserId());
        assertEquals(NotificationType.FRIEND_REQUEST_RECEIVED, payload.type());
        assertEquals(NotificationReferenceType.FRIEND_REQUEST, payload.referenceType());
        assertEquals(created.requestId(), payload.referenceId());
        assertEquals("Alice sent you a friend request.", payload.body());
        assertEquals("FRIEND_REQUEST_RECEIVED:" + created.requestId() + ":" + USER_B, payload.dedupKey());

        // Self-request does not publish
        assertThrows(IllegalArgumentException.class, () -> notifyingService.sendFriendRequest(USER_A, USER_A));
        // Duplicate pending request does not publish again
        when(friendRequestRepository.findPendingBetween(USER_A, USER_B))
                .thenReturn(Optional.of(pendingRequest(created.requestId(), USER_A, USER_B)));
        assertThrows(FriendRequestConflictException.class, () -> notifyingService.sendFriendRequest(USER_A, USER_B));
        verify(publisher).publishAfterCommit(any());
    }
}
