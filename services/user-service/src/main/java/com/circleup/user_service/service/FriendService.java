package com.circleup.user_service.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.hibernate.exception.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import com.circleup.user_service.client.NotificationEventPublisher;
import com.circleup.user_service.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.user_service.dto.AcceptInviteResponseDTO;
import com.circleup.user_service.dto.BlockedUserDTO;
import com.circleup.user_service.dto.FavoriteToggleResponseDTO;
import com.circleup.user_service.dto.FriendInviteLinkDTO;
import com.circleup.user_service.dto.FriendRequestResponseDTO;
import com.circleup.user_service.dto.FriendSummaryDTO;
import com.circleup.user_service.dto.FriendshipCheckResponseDTO;
import com.circleup.user_service.dto.FriendshipStatusResponseDTO;
import com.circleup.user_service.dto.UserSearchResultDTO;
import com.circleup.user_service.entity.FriendFavorite;
import com.circleup.user_service.entity.FriendFavoriteId;
import com.circleup.user_service.entity.FriendInviteLink;
import com.circleup.user_service.entity.FriendRequest;
import com.circleup.user_service.entity.FriendRequestStatus;
import com.circleup.user_service.entity.Friendship;
import com.circleup.user_service.entity.FriendshipId;
import com.circleup.user_service.entity.FriendshipStatus;
import com.circleup.user_service.entity.User;
import com.circleup.user_service.entity.UserBlock;
import com.circleup.user_service.entity.UserBlockId;
import com.circleup.user_service.exception.FriendRequestConflictException;
import com.circleup.user_service.exception.FriendRequestNotFoundException;
import com.circleup.user_service.exception.FriendshipNotFoundException;
import com.circleup.user_service.exception.UserBlockedException;
import com.circleup.user_service.exception.UserNotFoundException;
import com.circleup.user_service.repository.FriendFavoriteRepository;
import com.circleup.user_service.repository.FriendInviteLinkRepository;
import com.circleup.user_service.repository.FriendRequestRepository;
import com.circleup.user_service.repository.FriendshipRepository;
import com.circleup.user_service.repository.UserBlockRepository;
import com.circleup.user_service.repository.UserRepository;
import com.circleup.user_service.security.SimpleRateLimiter;

/**
 * Business layer for friend requests and mutual friendships.
 *
 * All caller identities must come from a verified JWT (REST) or mTLS client
 * identity (internal gRPC). Never establishes friendship from group membership.
 */
@Service
public class FriendService {

    private static final Logger log = LoggerFactory.getLogger(FriendService.class);
    private static final int MAX_PAGE_SIZE = 50;
    private static final int FRIEND_REQUEST_RATE_LIMIT_PER_MINUTE = 15;
    private static final int DEFAULT_INVITE_TTL_HOURS = 72;
    private static final int MAX_INVITE_TTL_HOURS = 720;
    private static final String POSTGRES_UNIQUE_VIOLATION_SQL_STATE = "23505";
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final FriendRequestRepository friendRequestRepository;
    private final FriendshipRepository friendshipRepository;
    private final UserRepository userRepository;
    private final NotificationEventPublisher notificationPublisher;
    private final FriendFavoriteRepository friendFavoriteRepository;
    private final UserBlockRepository userBlockRepository;
    private final FriendInviteLinkRepository friendInviteLinkRepository;
    private final SimpleRateLimiter rateLimiter;
    private final Clock clock;

    @Autowired
    public FriendService(
            FriendRequestRepository friendRequestRepository,
            FriendshipRepository friendshipRepository,
            UserRepository userRepository,
            NotificationEventPublisher notificationPublisher,
            FriendFavoriteRepository friendFavoriteRepository,
            UserBlockRepository userBlockRepository,
            FriendInviteLinkRepository friendInviteLinkRepository,
            SimpleRateLimiter rateLimiter) {
        this(
                friendRequestRepository,
                friendshipRepository,
                userRepository,
                notificationPublisher,
                friendFavoriteRepository,
                userBlockRepository,
                friendInviteLinkRepository,
                rateLimiter,
                Clock.systemUTC());
    }

    public FriendService(
            FriendRequestRepository friendRequestRepository,
            FriendshipRepository friendshipRepository,
            UserRepository userRepository,
            Clock clock) {
        this(friendRequestRepository, friendshipRepository, userRepository, null, null, null, null, null, clock);
    }

    public FriendService(
            FriendRequestRepository friendRequestRepository,
            FriendshipRepository friendshipRepository,
            UserRepository userRepository,
            NotificationEventPublisher notificationPublisher,
            Clock clock) {
        this(friendRequestRepository, friendshipRepository, userRepository, notificationPublisher, null, null, null, null, clock);
    }

    public FriendService(
            FriendRequestRepository friendRequestRepository,
            FriendshipRepository friendshipRepository,
            UserRepository userRepository,
            NotificationEventPublisher notificationPublisher,
            FriendFavoriteRepository friendFavoriteRepository,
            UserBlockRepository userBlockRepository,
            FriendInviteLinkRepository friendInviteLinkRepository,
            SimpleRateLimiter rateLimiter,
            Clock clock) {
        this.friendRequestRepository = friendRequestRepository;
        this.friendshipRepository = friendshipRepository;
        this.userRepository = userRepository;
        this.notificationPublisher = notificationPublisher;
        this.friendFavoriteRepository = friendFavoriteRepository;
        this.userBlockRepository = userBlockRepository;
        this.friendInviteLinkRepository = friendInviteLinkRepository;
        this.rateLimiter = rateLimiter;
        this.clock = clock;
    }

    @Transactional
    public FriendRequestResponseDTO sendFriendRequest(String rawCallerUserId, String rawRecipientUserId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String recipientUserId = requireCanonicalUuid(rawRecipientUserId, "recipientUserId");

        if (callerUserId.equals(recipientUserId)) {
            throw new IllegalArgumentException("You cannot send a friend request to yourself.");
        }

        if (rateLimiter != null) {
            rateLimiter.checkAllowed(
                    "friend-req:" + callerUserId,
                    FRIEND_REQUEST_RATE_LIMIT_PER_MINUTE,
                    Duration.ofMinutes(1),
                    "Too many friend requests. Please wait a moment and try again.");
        }

        requireUserExists(callerUserId);
        User recipient = userRepository.findById(recipientUserId)
                .orElseThrow(() -> new UserNotFoundException(recipientUserId));

        if (isBlockedBetween(callerUserId, recipientUserId)) {
            throw new UserBlockedException("Cannot send a friend request to this user.");
        }

        FriendshipId pairId = FriendshipId.canonical(callerUserId, recipientUserId);
        if (friendshipRepository.existsById(pairId)) {
            throw new FriendRequestConflictException(
                    "ALREADY_FRIENDS",
                    "You are already friends with this user.");
        }

        Optional<FriendRequest> existingPending = friendRequestRepository.findPendingBetween(callerUserId, recipientUserId);
        if (existingPending.isPresent()) {
            FriendRequest pending = existingPending.get();
            if (pending.getSenderUserId().equals(callerUserId)) {
                throw new FriendRequestConflictException(
                        "FRIEND_REQUEST_ALREADY_EXISTS",
                        "A pending friend request has already been sent to this user.");
            }
            throw new FriendRequestConflictException(
                    "FRIEND_REQUEST_ALREADY_RECEIVED",
                    "This user has already sent you a pending friend request. Accept the existing request instead.");
        }

        Instant now = clock.instant();
        FriendRequest request = new FriendRequest();
        request.setRequestId(UUID.randomUUID().toString());
        request.setSenderUserId(callerUserId);
        request.setReceiverUserId(recipientUserId);
        request.setStatus(FriendRequestStatus.PENDING);
        request.setCreatedAt(now);
        request.setUpdatedAt(now);

        try {
            FriendRequest saved = friendRequestRepository.saveAndFlush(request);
            log.info("Friend request created requestId={}", saved.getRequestId());
            if (notificationPublisher != null) {
                String senderName = userRepository.findById(callerUserId)
                        .map(User::getFullName)
                        .filter(name -> name != null && !name.isBlank())
                        .map(String::trim)
                        .orElse("Someone");
                String dedupKey = "FRIEND_REQUEST_RECEIVED:" + saved.getRequestId() + ":" + saved.getReceiverUserId();
                notificationPublisher.publishAfterCommit(new NotificationPayload(
                        saved.getReceiverUserId(),
                        saved.getSenderUserId(),
                        NotificationType.FRIEND_REQUEST_RECEIVED,
                        "New friend request",
                        senderName + " sent you a friend request.",
                        NotificationReferenceType.FRIEND_REQUEST,
                        saved.getRequestId(),
                        null,
                        dedupKey));
            }
            return toRequestResponse(saved, toSearchResult(recipient));
        } catch (DataIntegrityViolationException ex) {
            if (isUniqueViolation(ex)) {
                throw new FriendRequestConflictException(
                        "FRIEND_REQUEST_ALREADY_EXISTS",
                        "A pending friend request already exists between these users.");
            }
            throw ex;
        }
    }

    @Transactional(readOnly = true)
    public List<FriendRequestResponseDTO> listReceivedRequests(String rawCallerUserId, int page, int size) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        validatePagination(page, size);
        List<FriendRequest> requests = friendRequestRepository
                .findByReceiverUserIdAndStatusOrderByCreatedAtDesc(
                        callerUserId, FriendRequestStatus.PENDING, PageRequest.of(page, size));
        return mapRequestsWithUsers(requests, FriendRequest::getSenderUserId);
    }

    @Transactional(readOnly = true)
    public List<FriendRequestResponseDTO> listSentRequests(String rawCallerUserId, int page, int size) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        validatePagination(page, size);
        List<FriendRequest> requests = friendRequestRepository
                .findBySenderUserIdAndStatusOrderByCreatedAtDesc(
                        callerUserId, FriendRequestStatus.PENDING, PageRequest.of(page, size));
        return mapRequestsWithUsers(requests, FriendRequest::getReceiverUserId);
    }

    @Transactional
    public FriendRequestResponseDTO acceptFriendRequest(String rawCallerUserId, String rawRequestId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String requestId = requireCanonicalUuid(rawRequestId, "requestId");

        FriendRequest request = requireRequestForUpdate(requestId);
        if (!request.getReceiverUserId().equals(callerUserId)) {
            throw new AccessDeniedException("Only the recipient can accept a friend request.");
        }
        if (request.getStatus() != FriendRequestStatus.PENDING) {
            throw new FriendRequestConflictException(
                    "FRIEND_REQUEST_NOT_PENDING",
                    "Only pending friend requests can be accepted.");
        }
        if (isBlockedBetween(request.getSenderUserId(), request.getReceiverUserId())) {
            throw new UserBlockedException("Cannot accept a friend request from a blocked user.");
        }

        Instant now = clock.instant();
        request.setStatus(FriendRequestStatus.ACCEPTED);
        request.setUpdatedAt(now);
        request.setRespondedAt(now);
        FriendRequest saved = friendRequestRepository.saveAndFlush(request);

        FriendshipId pairId = FriendshipId.canonical(saved.getSenderUserId(), saved.getReceiverUserId());
        if (friendshipRepository.existsById(pairId)) {
            throw new FriendRequestConflictException(
                    "ALREADY_FRIENDS",
                    "You are already friends with this user.");
        }

        try {
            friendshipRepository.saveAndFlush(new Friendship(pairId, saved.getRequestId(), now));
        } catch (DataIntegrityViolationException ex) {
            if (isUniqueViolation(ex)) {
                throw new FriendRequestConflictException(
                        "ALREADY_FRIENDS",
                        "You are already friends with this user.");
            }
            throw ex;
        }

        log.info("Friend request accepted requestId={}", saved.getRequestId());
        UserSearchResultDTO sender = loadUserSummary(saved.getSenderUserId());
        return toRequestResponse(saved, sender);
    }

    @Transactional
    public FriendRequestResponseDTO rejectFriendRequest(String rawCallerUserId, String rawRequestId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String requestId = requireCanonicalUuid(rawRequestId, "requestId");

        FriendRequest request = requireRequestForUpdate(requestId);
        if (!request.getReceiverUserId().equals(callerUserId)) {
            throw new AccessDeniedException("Only the recipient can reject a friend request.");
        }
        if (request.getStatus() != FriendRequestStatus.PENDING) {
            throw new FriendRequestConflictException(
                    "FRIEND_REQUEST_NOT_PENDING",
                    "Only pending friend requests can be rejected.");
        }

        Instant now = clock.instant();
        request.setStatus(FriendRequestStatus.REJECTED);
        request.setUpdatedAt(now);
        request.setRespondedAt(now);
        FriendRequest saved = friendRequestRepository.saveAndFlush(request);
        log.info("Friend request rejected requestId={}", saved.getRequestId());
        UserSearchResultDTO sender = loadUserSummary(saved.getSenderUserId());
        return toRequestResponse(saved, sender);
    }

    @Transactional
    public void cancelFriendRequest(String rawCallerUserId, String rawRequestId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String requestId = requireCanonicalUuid(rawRequestId, "requestId");

        FriendRequest request = requireRequestForUpdate(requestId);
        if (!request.getSenderUserId().equals(callerUserId)) {
            throw new AccessDeniedException("Only the sender can cancel a friend request.");
        }
        if (request.getStatus() != FriendRequestStatus.PENDING) {
            throw new FriendRequestConflictException(
                    "FRIEND_REQUEST_NOT_PENDING",
                    "Only pending friend requests can be cancelled.");
        }

        Instant now = clock.instant();
        request.setStatus(FriendRequestStatus.CANCELLED);
        request.setUpdatedAt(now);
        request.setRespondedAt(now);
        friendRequestRepository.saveAndFlush(request);
        log.info("Friend request cancelled requestId={}", request.getRequestId());
    }

    @Transactional(readOnly = true)
    public List<FriendSummaryDTO> listFriends(String rawCallerUserId, int page, int size) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        validatePagination(page, size);

        List<Friendship> friendships = friendshipRepository.findAllByUserId(
                callerUserId, PageRequest.of(page, size));
        if (friendships.isEmpty()) {
            return List.of();
        }

        List<String> friendIds = friendships.stream()
                .map(f -> f.otherUserId(callerUserId))
                .toList();
        Map<String, User> usersById = userRepository.findAllById(friendIds).stream()
                .collect(Collectors.toMap(User::getUserId, Function.identity()));
        Set<String> favoriteIds = friendFavoriteRepository != null
                ? friendFavoriteRepository.findByIdOwnerUserId(callerUserId).stream()
                        .map(fav -> fav.getId().getFriendUserId())
                        .collect(Collectors.toCollection(HashSet::new))
                : Set.of();

        return friendships.stream()
                .map(f -> {
                    String otherId = f.otherUserId(callerUserId);
                    User user = usersById.get(otherId);
                    return new FriendSummaryDTO(
                            otherId,
                            user != null ? user.getFullName() : null,
                            user != null ? user.getEmail() : null,
                            user != null ? user.getProfileImage() : null,
                            f.getCreatedAt(),
                            favoriteIds.contains(otherId));
                })
                .toList();
    }

    @Transactional(readOnly = true)
    public FriendshipStatusResponseDTO getFriendshipStatus(String rawCallerUserId, String rawOtherUserId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String otherUserId = requireCanonicalUuid(rawOtherUserId, "userId");

        if (callerUserId.equals(otherUserId)) {
            return new FriendshipStatusResponseDTO(otherUserId, FriendshipStatus.NONE, null);
        }

        FriendshipId pairId = FriendshipId.canonical(callerUserId, otherUserId);
        if (friendshipRepository.existsById(pairId)) {
            return new FriendshipStatusResponseDTO(otherUserId, FriendshipStatus.FRIENDS, null);
        }

        Optional<FriendRequest> pending = friendRequestRepository.findPendingBetween(callerUserId, otherUserId);
        if (pending.isPresent()) {
            FriendRequest req = pending.get();
            FriendshipStatus status = req.getSenderUserId().equals(callerUserId)
                    ? FriendshipStatus.REQUEST_SENT
                    : FriendshipStatus.REQUEST_RECEIVED;
            return new FriendshipStatusResponseDTO(otherUserId, status, req.getRequestId());
        }

        return new FriendshipStatusResponseDTO(otherUserId, FriendshipStatus.NONE, null);
    }

    @Transactional(readOnly = true)
    public FriendshipCheckResponseDTO checkAcceptedFriendship(String rawUserId1, String rawUserId2) {
        String userId1 = requireCanonicalUuid(rawUserId1, "userId1");
        String userId2 = requireCanonicalUuid(rawUserId2, "userId2");
        boolean areFriends = areAcceptedFriendsCanonical(userId1, userId2);
        return new FriendshipCheckResponseDTO(
                userId1,
                userId2,
                areFriends,
                areFriends ? FriendshipStatus.FRIENDS.name() : FriendshipStatus.NONE.name());
    }

    @Transactional(readOnly = true)
    public boolean areAcceptedFriends(String rawUserId1, String rawUserId2) {
        String userId1 = requireCanonicalUuid(rawUserId1, "userId1");
        String userId2 = requireCanonicalUuid(rawUserId2, "userId2");
        return areAcceptedFriendsCanonical(userId1, userId2);
    }

    private boolean areAcceptedFriendsCanonical(String userId1, String userId2) {
        if (userId1.equals(userId2)) {
            return false;
        }
        if (isBlockedBetween(userId1, userId2)) {
            return false;
        }
        return friendshipRepository.existsById(FriendshipId.canonical(userId1, userId2));
    }

    private boolean isBlockedBetween(String userId1, String userId2) {
        return userBlockRepository != null && userBlockRepository.existsBetween(userId1, userId2);
    }

    @Transactional
    public FavoriteToggleResponseDTO setFavorite(String rawCallerUserId, String rawFriendUserId, boolean favorite) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String friendUserId = requireCanonicalUuid(rawFriendUserId, "friendUserId");
        if (callerUserId.equals(friendUserId)) {
            throw new IllegalArgumentException("You cannot favorite yourself.");
        }
        FriendshipId pairId = FriendshipId.canonical(callerUserId, friendUserId);
        if (!friendshipRepository.existsById(pairId)) {
            throw new FriendshipNotFoundException(friendUserId);
        }
        if (favorite) {
            FriendFavoriteId id = new FriendFavoriteId(callerUserId, friendUserId);
            if (!friendFavoriteRepository.existsById(id)) {
                friendFavoriteRepository.save(new FriendFavorite(id, clock.instant()));
            }
        } else {
            friendFavoriteRepository.deleteByIdOwnerUserIdAndIdFriendUserId(callerUserId, friendUserId);
        }
        return new FavoriteToggleResponseDTO(friendUserId, favorite);
    }

    @Transactional
    public void blockUser(String rawCallerUserId, String rawTargetUserId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String targetUserId = requireCanonicalUuid(rawTargetUserId, "userId");
        if (callerUserId.equals(targetUserId)) {
            throw new IllegalArgumentException("You cannot block yourself.");
        }
        requireUserExists(callerUserId);
        requireUserExists(targetUserId);

        UserBlockId blockId = new UserBlockId(callerUserId, targetUserId);
        if (!userBlockRepository.existsById(blockId)) {
            userBlockRepository.save(new UserBlock(blockId, clock.instant()));
        }

        // Remove any existing friendship and favorites in both directions.
        FriendshipId pairId = FriendshipId.canonical(callerUserId, targetUserId);
        if (friendshipRepository.existsById(pairId)) {
            friendshipRepository.deleteById(pairId);
        }
        if (friendFavoriteRepository != null) {
            friendFavoriteRepository.deleteByIdOwnerUserIdAndIdFriendUserId(callerUserId, targetUserId);
            friendFavoriteRepository.deleteByIdOwnerUserIdAndIdFriendUserId(targetUserId, callerUserId);
        }

        // Cancel any pending friend request between the two users.
        friendRequestRepository.findPendingBetween(callerUserId, targetUserId).ifPresent(pending -> {
            Instant now = clock.instant();
            pending.setStatus(FriendRequestStatus.CANCELLED);
            pending.setUpdatedAt(now);
            pending.setRespondedAt(now);
            friendRequestRepository.save(pending);
        });
        log.info("User blocked and relationship cleared");
    }

    @Transactional
    public void unblockUser(String rawCallerUserId, String rawTargetUserId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String targetUserId = requireCanonicalUuid(rawTargetUserId, "userId");
        UserBlockId blockId = new UserBlockId(callerUserId, targetUserId);
        if (userBlockRepository.existsById(blockId)) {
            userBlockRepository.deleteById(blockId);
            log.info("User unblocked");
        }
    }

    @Transactional(readOnly = true)
    public List<BlockedUserDTO> listBlockedUsers(String rawCallerUserId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        List<UserBlock> blocks = userBlockRepository.findByIdBlockerUserIdOrderByCreatedAtDesc(callerUserId);
        if (blocks.isEmpty()) {
            return List.of();
        }
        List<String> blockedIds = blocks.stream().map(b -> b.getId().getBlockedUserId()).toList();
        Map<String, User> usersById = userRepository.findAllById(blockedIds).stream()
                .collect(Collectors.toMap(User::getUserId, Function.identity()));
        return blocks.stream()
                .map(b -> {
                    String id = b.getId().getBlockedUserId();
                    User u = usersById.get(id);
                    return new BlockedUserDTO(
                            id,
                            u != null ? u.getFullName() : "CircleUp Member",
                            u != null ? u.getProfileImage() : null,
                            b.getCreatedAt());
                })
                .toList();
    }

    @Transactional
    public FriendInviteLinkDTO createInviteLink(String rawCallerUserId, Integer requestedTtlHours) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        requireUserExists(callerUserId);
        int ttlHours = requestedTtlHours != null ? requestedTtlHours : DEFAULT_INVITE_TTL_HOURS;
        if (ttlHours < 1 || ttlHours > MAX_INVITE_TTL_HOURS) {
            throw new IllegalArgumentException("ttlHours must be between 1 and " + MAX_INVITE_TTL_HOURS + ".");
        }
        byte[] rawBytes = new byte[24];
        SECURE_RANDOM.nextBytes(rawBytes);
        String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(rawBytes);
        String tokenHash = sha256Hex(rawToken);
        Instant now = clock.instant();
        Instant expiresAt = now.plus(Duration.ofHours(ttlHours));
        String inviteId = UUID.randomUUID().toString();
        FriendInviteLink saved = friendInviteLinkRepository.save(
                new FriendInviteLink(inviteId, callerUserId, tokenHash, expiresAt, false, now));
        return new FriendInviteLinkDTO(saved.getInviteId(), rawToken, saved.getExpiresAt(), saved.isRevoked(), saved.getCreatedAt());
    }

    @Transactional(readOnly = true)
    public List<FriendInviteLinkDTO> listInviteLinks(String rawCallerUserId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        return friendInviteLinkRepository.findByOwnerUserIdOrderByCreatedAtDesc(callerUserId).stream()
                .map(link -> new FriendInviteLinkDTO(link.getInviteId(), null, link.getExpiresAt(), link.isRevoked(), link.getCreatedAt()))
                .toList();
    }

    @Transactional
    public void revokeInviteLink(String rawCallerUserId, String rawInviteId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String inviteId = requireCanonicalUuid(rawInviteId, "inviteId");
        FriendInviteLink link = friendInviteLinkRepository.findById(inviteId)
                .orElseThrow(() -> new FriendRequestNotFoundException("Invite link not found."));
        if (!link.getOwnerUserId().equals(callerUserId)) {
            throw new AccessDeniedException("Only the owner can revoke an invite link.");
        }
        if (!link.isRevoked()) {
            link.setRevoked(true);
            friendInviteLinkRepository.save(link);
        }
    }

    @Transactional
    public AcceptInviteResponseDTO acceptInviteLink(String rawCallerUserId, String rawToken) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        if (rawToken == null || rawToken.isBlank()) {
            throw new IllegalArgumentException("Invite token must not be blank.");
        }
        String tokenHash = sha256Hex(rawToken.trim());
        FriendInviteLink link = friendInviteLinkRepository.findByTokenHash(tokenHash)
                .orElseThrow(() -> new FriendRequestNotFoundException("Invite link is invalid or expired."));
        if (link.isRevoked() || !link.getExpiresAt().isAfter(clock.instant())) {
            throw new FriendRequestConflictException("INVITE_EXPIRED", "This invite link has expired or been revoked.");
        }
        String inviterUserId = link.getOwnerUserId();
        if (inviterUserId.equals(callerUserId)) {
            throw new IllegalArgumentException("You cannot accept your own invite link.");
        }
        if (isBlockedBetween(callerUserId, inviterUserId)) {
            throw new UserBlockedException("Cannot connect with this user.");
        }
        String inviterName = userRepository.findById(inviterUserId)
                .map(User::getFullName)
                .orElse("CircleUp Member");
        if (friendshipRepository.existsById(FriendshipId.canonical(callerUserId, inviterUserId))) {
            return new AcceptInviteResponseDTO(inviterUserId, inviterName, "ALREADY_FRIENDS", null);
        }
        Optional<FriendRequest> existingPending = friendRequestRepository.findPendingBetween(callerUserId, inviterUserId);
        if (existingPending.isPresent()) {
            FriendRequest pending = existingPending.get();
            if (pending.getReceiverUserId().equals(callerUserId)) {
                acceptFriendRequest(callerUserId, pending.getRequestId());
                return new AcceptInviteResponseDTO(inviterUserId, inviterName, "FRIENDS", pending.getRequestId());
            }
            return new AcceptInviteResponseDTO(inviterUserId, inviterName, "REQUEST_SENT", pending.getRequestId());
        }
        FriendRequestResponseDTO created = sendFriendRequest(callerUserId, inviterUserId);
        return new AcceptInviteResponseDTO(inviterUserId, inviterName, "REQUEST_SENT", created.requestId());
    }

    private static String sha256Hex(String value) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    @Transactional
    public void unfriend(String rawCallerUserId, String rawOtherUserId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String otherUserId = requireCanonicalUuid(rawOtherUserId, "userId");

        if (callerUserId.equals(otherUserId)) {
            throw new IllegalArgumentException("You cannot unfriend yourself.");
        }

        FriendshipId pairId = FriendshipId.canonical(callerUserId, otherUserId);
        if (!friendshipRepository.existsById(pairId)) {
            throw new FriendshipNotFoundException(otherUserId);
        }
        friendshipRepository.deleteById(pairId);
        log.info("Friendship removed between canonical pair");
    }

    private FriendRequest requireRequestForUpdate(String requestId) {
        return friendRequestRepository.findByIdForUpdate(requestId)
                .orElseThrow(() -> new FriendRequestNotFoundException(requestId));
    }

    private void requireUserExists(String userId) {
        if (!userRepository.existsById(userId)) {
            throw new UserNotFoundException(userId);
        }
    }

    private List<FriendRequestResponseDTO> mapRequestsWithUsers(
            List<FriendRequest> requests,
            Function<FriendRequest, String> counterpartIdExtractor) {
        if (requests.isEmpty()) {
            return List.of();
        }
        List<String> counterpartIds = requests.stream()
                .map(counterpartIdExtractor)
                .distinct()
                .toList();
        Map<String, UserSearchResultDTO> usersById = userRepository.findAllById(counterpartIds).stream()
                .collect(Collectors.toMap(User::getUserId, this::toSearchResult));
        return requests.stream()
                .map(req -> toRequestResponse(req, usersById.get(counterpartIdExtractor.apply(req))))
                .toList();
    }

    private UserSearchResultDTO loadUserSummary(String userId) {
        return userRepository.findById(userId).map(this::toSearchResult).orElse(null);
    }

    private UserSearchResultDTO toSearchResult(User user) {
        // Privacy: never expose email of non-friends on friend requests / invite previews.
        return new UserSearchResultDTO(
                user.getUserId(),
                user.getFullName(),
                null,
                user.getProfileImage());
    }

    private FriendRequestResponseDTO toRequestResponse(FriendRequest req, UserSearchResultDTO counterpart) {
        return new FriendRequestResponseDTO(
                req.getRequestId(),
                req.getSenderUserId(),
                req.getReceiverUserId(),
                req.getStatus(),
                req.getCreatedAt(),
                req.getUpdatedAt(),
                req.getRespondedAt(),
                counterpart);
    }

    private static void validatePagination(int page, int size) {
        if (page < 0) {
            throw new IllegalArgumentException("page must be greater than or equal to 0.");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("size must be between 1 and " + MAX_PAGE_SIZE + ".");
        }
    }

    static String requireCanonicalUuid(String rawValue, String fieldName) {
        if (rawValue == null || rawValue.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must be a valid UUID.");
        }
        try {
            return UUID.fromString(rawValue.trim()).toString().toLowerCase(Locale.ROOT);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException(fieldName + " must be a valid UUID.");
        }
    }

    private static boolean isUniqueViolation(DataIntegrityViolationException ex) {
        Throwable current = ex;
        while (current != null) {
            if (current instanceof ConstraintViolationException cve) {
                if (cve.getSQLException() != null
                        && POSTGRES_UNIQUE_VIOLATION_SQL_STATE.equals(cve.getSQLState())) {
                    return true;
                }
            }
            String message = current.getMessage();
            if (message != null && (message.contains("uq_friend_requests_pending_pair")
                    || message.contains("pk_friendships")
                    || message.contains("uq_friendships_source_request"))) {
                return true;
            }
            current = current.getCause();
        }
        return false;
    }
}
