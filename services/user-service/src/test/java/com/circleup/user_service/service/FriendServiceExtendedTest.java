package com.circleup.user_service.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.access.AccessDeniedException;

import com.circleup.user_service.dto.FriendInviteLinkDTO;
import com.circleup.user_service.entity.FriendFavorite;
import com.circleup.user_service.entity.FriendFavoriteId;
import com.circleup.user_service.entity.FriendInviteLink;
import com.circleup.user_service.entity.FriendRequest;
import com.circleup.user_service.entity.FriendRequestStatus;
import com.circleup.user_service.entity.FriendshipId;
import com.circleup.user_service.entity.User;
import com.circleup.user_service.entity.UserBlock;
import com.circleup.user_service.entity.UserBlockId;
import com.circleup.user_service.exception.FriendRequestConflictException;
import com.circleup.user_service.exception.FriendRequestNotFoundException;
import com.circleup.user_service.exception.UserBlockedException;
import com.circleup.user_service.repository.FriendFavoriteRepository;
import com.circleup.user_service.repository.FriendInviteLinkRepository;
import com.circleup.user_service.repository.FriendRequestRepository;
import com.circleup.user_service.repository.FriendshipRepository;
import com.circleup.user_service.repository.UserBlockRepository;
import com.circleup.user_service.repository.UserRepository;
import com.circleup.user_service.security.SimpleRateLimiter;

class FriendServiceExtendedTest {

    private static final String USER_A = "11111111-1111-1111-1111-111111111111";
    private static final String USER_B = "22222222-2222-2222-2222-222222222222";
    private static final Instant NOW = Instant.parse("2026-12-29T07:00:00Z");

    private FriendRequestRepository requestRepository;
    private FriendshipRepository friendshipRepository;
    private UserRepository userRepository;
    private FriendFavoriteRepository favoriteRepository;
    private UserBlockRepository blockRepository;
    private FriendInviteLinkRepository inviteRepository;
    private FriendService service;

    @BeforeEach
    void setUp() {
        requestRepository = mock(FriendRequestRepository.class);
        friendshipRepository = mock(FriendshipRepository.class);
        userRepository = mock(UserRepository.class);
        favoriteRepository = mock(FriendFavoriteRepository.class);
        blockRepository = mock(UserBlockRepository.class);
        inviteRepository = mock(FriendInviteLinkRepository.class);
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        service = new FriendService(
                requestRepository,
                friendshipRepository,
                userRepository,
                null,
                favoriteRepository,
                blockRepository,
                inviteRepository,
                new SimpleRateLimiter(clock),
                clock);
    }

    @Test
    void favoritesBlocksAndBlockedListReflectRelationshipChanges() {
        FriendshipId pairId = FriendshipId.canonical(USER_A, USER_B);
        FriendFavoriteId favoriteId = new FriendFavoriteId(USER_A, USER_B);
        UserBlockId blockId = new UserBlockId(USER_A, USER_B);
        when(friendshipRepository.existsById(pairId)).thenReturn(true);
        when(userRepository.existsById(USER_A)).thenReturn(true);
        when(userRepository.existsById(USER_B)).thenReturn(true);
        when(userRepository.findAllById(List.of(USER_B))).thenReturn(List.of(user(USER_B, "Bob")));
        when(blockRepository.existsById(blockId)).thenReturn(false, true);

        assertTrue(service.setFavorite(USER_A, USER_B, true).favorite());
        verify(favoriteRepository).save(any(FriendFavorite.class));
        assertFalse(service.setFavorite(USER_A, USER_B, false).favorite());
        verify(favoriteRepository).deleteByIdOwnerUserIdAndIdFriendUserId(USER_A, USER_B);

        FriendRequest pending = new FriendRequest();
        pending.setRequestId(UUID.randomUUID().toString());
        pending.setSenderUserId(USER_A);
        pending.setReceiverUserId(USER_B);
        pending.setStatus(FriendRequestStatus.PENDING);
        when(requestRepository.findPendingBetween(USER_A, USER_B)).thenReturn(Optional.of(pending));

        service.blockUser(USER_A, USER_B);
        assertEquals(FriendRequestStatus.CANCELLED, pending.getStatus());
        assertEquals(NOW, pending.getRespondedAt());
        verify(blockRepository).save(any(UserBlock.class));
        verify(friendshipRepository).deleteById(pairId);
        verify(favoriteRepository).deleteByIdOwnerUserIdAndIdFriendUserId(USER_B, USER_A);
        verify(requestRepository).save(pending);

        UserBlock block = new UserBlock(blockId, NOW);
        when(blockRepository.findByIdBlockerUserIdOrderByCreatedAtDesc(USER_A)).thenReturn(List.of(block));
        var blockedUsers = service.listBlockedUsers(USER_A);
        assertEquals(1, blockedUsers.size());
        assertEquals("Bob", blockedUsers.get(0).fullName());

        when(blockRepository.existsBetween(USER_A, USER_B)).thenReturn(true);
        assertFalse(service.areAcceptedFriends(USER_A, USER_B));
        service.unblockUser(USER_A, USER_B);
        verify(blockRepository).deleteById(blockId);
    }

    @Test
    void inviteLinksAreHashedAndAcceptCreatesFriendRequest() {
        when(userRepository.existsById(USER_A)).thenReturn(true);
        when(userRepository.existsById(USER_B)).thenReturn(true);
        when(userRepository.findById(USER_A)).thenReturn(Optional.of(user(USER_A, "Alice")));
        when(friendshipRepository.existsById(FriendshipId.canonical(USER_B, USER_A))).thenReturn(false);
        when(requestRepository.findPendingBetween(USER_B, USER_A)).thenReturn(Optional.empty());
        when(requestRepository.saveAndFlush(any(FriendRequest.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(inviteRepository.save(any(FriendInviteLink.class))).thenAnswer(invocation -> invocation.getArgument(0));

        FriendInviteLinkDTO created = service.createInviteLink(USER_A, 24);
        assertNotNull(created.token());
        assertEquals(NOW.plus(Duration.ofHours(24)), created.expiresAt());
        ArgumentCaptor<FriendInviteLink> linkCaptor = ArgumentCaptor.forClass(FriendInviteLink.class);
        verify(inviteRepository).save(linkCaptor.capture());
        FriendInviteLink saved = linkCaptor.getValue();
        assertTrue(saved.getTokenHash().matches("[0-9a-f]{64}"));
        assertFalse(saved.getTokenHash().equals(created.token()));

        when(inviteRepository.findByOwnerUserIdOrderByCreatedAtDesc(USER_A)).thenReturn(List.of(saved));
        List<FriendInviteLinkDTO> listed = service.listInviteLinks(USER_A);
        assertEquals(1, listed.size());
        assertNull(listed.get(0).token());

        when(inviteRepository.findById(created.inviteId())).thenReturn(Optional.of(saved));
        service.revokeInviteLink(USER_A, created.inviteId());
        assertTrue(saved.isRevoked());
        verify(inviteRepository, times(2)).save(saved);

        FriendInviteLink activeLink = new FriendInviteLink(
                UUID.randomUUID().toString(), USER_A, "a".repeat(64), NOW.plus(Duration.ofHours(24)), false, NOW);
        when(inviteRepository.findByTokenHash(anyString())).thenReturn(Optional.of(activeLink));
        var accepted = service.acceptInviteLink(USER_B, "raw-invite-token");
        assertEquals(USER_A, accepted.inviterUserId());
        assertEquals("REQUEST_SENT", accepted.status());
        assertNotNull(accepted.requestId());
    }

    @Test
    void inviteLinksRejectInvalidOwnershipExpiryAndBlockedUsers() {
        when(userRepository.existsById(USER_A)).thenReturn(true);
        assertThrows(IllegalArgumentException.class, () -> service.createInviteLink(USER_A, 0));

        FriendInviteLink link = new FriendInviteLink(
                UUID.randomUUID().toString(), USER_A, "b".repeat(64), NOW, false, NOW);
        when(inviteRepository.findById(link.getInviteId())).thenReturn(Optional.of(link));
        assertThrows(AccessDeniedException.class, () -> service.revokeInviteLink(USER_B, link.getInviteId()));
        assertThrows(FriendRequestNotFoundException.class, () -> service.revokeInviteLink(USER_A, UUID.randomUUID().toString()));

        when(inviteRepository.findByTokenHash(anyString())).thenReturn(Optional.of(link));
        assertThrows(FriendRequestConflictException.class, () -> service.acceptInviteLink(USER_B, "expired-token"));

        FriendInviteLink activeLink = new FriendInviteLink(
                UUID.randomUUID().toString(), USER_A, "c".repeat(64), NOW.plus(Duration.ofHours(1)), false, NOW);
        when(inviteRepository.findByTokenHash(anyString())).thenReturn(Optional.of(activeLink));
        assertThrows(IllegalArgumentException.class, () -> service.acceptInviteLink(USER_A, "own-token"));
        when(blockRepository.existsBetween(USER_B, USER_A)).thenReturn(true);
        assertThrows(UserBlockedException.class, () -> service.acceptInviteLink(USER_B, "blocked-token"));
    }

    private static User user(String id, String name) {
        User user = new User();
        user.setUserId(id);
        user.setFullName(name);
        user.setEmail(name.toLowerCase() + "@test.local");
        return user;
    }
}
