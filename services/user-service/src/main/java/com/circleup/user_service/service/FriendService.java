package com.circleup.user_service.service;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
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
import com.circleup.user_service.dto.FriendRequestResponseDTO;
import com.circleup.user_service.dto.FriendSummaryDTO;
import com.circleup.user_service.dto.FriendshipCheckResponseDTO;
import com.circleup.user_service.dto.FriendshipStatusResponseDTO;
import com.circleup.user_service.dto.UserSearchResultDTO;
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
    private static final String POSTGRES_UNIQUE_VIOLATION_SQL_STATE = "23505";

    private final FriendRequestRepository friendRequestRepository;
    private final FriendshipRepository friendshipRepository;
    private final UserRepository userRepository;
    private final NotificationEventPublisher notificationPublisher;
    private final Clock clock;

    @Autowired
    public FriendService(
            FriendRequestRepository friendRequestRepository,
            FriendshipRepository friendshipRepository,
            UserRepository userRepository,
            NotificationEventPublisher notificationPublisher) {
        this(friendRequestRepository, friendshipRepository, userRepository, notificationPublisher, Clock.systemUTC());
    }

    public FriendService(
            FriendRequestRepository friendRequestRepository,
            FriendshipRepository friendshipRepository,
            UserRepository userRepository,
            Clock clock) {
        this(friendRequestRepository, friendshipRepository, userRepository, null, clock);
    }

    public FriendService(
            FriendRequestRepository friendRequestRepository,
            FriendshipRepository friendshipRepository,
            UserRepository userRepository,
            NotificationEventPublisher notificationPublisher,
            Clock clock) {
        this.friendRequestRepository = friendRequestRepository;
        this.friendshipRepository = friendshipRepository;
        this.userRepository = userRepository;
        this.notificationPublisher = notificationPublisher;
        this.clock = clock;
    }

    @Transactional
    public FriendRequestResponseDTO sendFriendRequest(String rawCallerUserId, String rawRecipientUserId) {
        String callerUserId = requireCanonicalUuid(rawCallerUserId, "callerUserId");
        String recipientUserId = requireCanonicalUuid(rawRecipientUserId, "recipientUserId");

        if (callerUserId.equals(recipientUserId)) {
            throw new IllegalArgumentException("You cannot send a friend request to yourself.");
        }

        requireUserExists(callerUserId);
        User recipient = userRepository.findById(recipientUserId)
                .orElseThrow(() -> new UserNotFoundException(recipientUserId));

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

        return friendships.stream()
                .map(f -> {
                    String otherId = f.otherUserId(callerUserId);
                    User user = usersById.get(otherId);
                    return new FriendSummaryDTO(
                            otherId,
                            user != null ? user.getFullName() : null,
                            user != null ? user.getEmail() : null,
                            user != null ? user.getProfileImage() : null,
                            f.getCreatedAt());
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
        return friendshipRepository.existsById(FriendshipId.canonical(userId1, userId2));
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
        return new UserSearchResultDTO(
                user.getUserId(),
                user.getFullName(),
                user.getEmail(),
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
