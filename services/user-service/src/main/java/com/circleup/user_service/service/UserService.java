package com.circleup.user_service.service;

import java.time.Duration;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import org.hibernate.exception.ConstraintViolationException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.circleup.user_service.cache.UserProfileCacheService;
import com.circleup.user_service.dto.UserCreateRequestDTO;
import com.circleup.user_service.dto.UserResponseDTO;
import com.circleup.user_service.dto.UserSearchResultDTO;
import com.circleup.user_service.dto.UserUpdateRequestDTO;
import com.circleup.user_service.entity.AccountType;
import com.circleup.user_service.entity.FriendshipId;
import com.circleup.user_service.entity.User;
import com.circleup.user_service.exception.EmailAlreadyInUseException;
import com.circleup.user_service.exception.UserAlreadyExistsException;
import com.circleup.user_service.exception.UserNotFoundException;
import com.circleup.user_service.repository.FriendshipRepository;
import com.circleup.user_service.repository.UserBlockRepository;
import com.circleup.user_service.repository.UserRepository;
import com.circleup.user_service.security.SimpleRateLimiter;

/**
 * Business layer for user profiles.
 *
 * Responsibilities:
 * - translate DTOs to/from the User entity,
 * - persist new profiles under the verified Auth Service user ID (sub),
 * - reject duplicate profiles (same userId or email) with HTTP 409 exceptions,
 *   including concurrent races hitting the {@code pk_users} primary-key constraint,
 * - apply partial profile updates.
 */
@Service
public class UserService {

    static final String PRIMARY_KEY_CONSTRAINT = "pk_users";
    static final int MIN_SEARCH_QUERY_LENGTH = 3;
    static final int MAX_SEARCH_QUERY_LENGTH = 100;
    static final int DEFAULT_SEARCH_LIMIT = 10;
    static final int MAX_SEARCH_LIMIT = 20;
    static final int MAX_BATCH_LOOKUP_SIZE = 100;
    static final int SEARCH_RATE_LIMIT_PER_MINUTE = 30;
    private static final String POSTGRES_UNIQUE_VIOLATION_SQL_STATE = "23505";

    private final UserRepository userRepository;
    private final UserProfileCacheService profileCacheService;
    private final FriendshipRepository friendshipRepository;
    private final UserBlockRepository userBlockRepository;
    private final SimpleRateLimiter rateLimiter;

    @Autowired
    public UserService(
            UserRepository userRepository,
            UserProfileCacheService profileCacheService,
            FriendshipRepository friendshipRepository,
            UserBlockRepository userBlockRepository,
            SimpleRateLimiter rateLimiter) {
        this.userRepository = userRepository;
        this.profileCacheService = profileCacheService;
        this.friendshipRepository = friendshipRepository;
        this.userBlockRepository = userBlockRepository;
        this.rateLimiter = rateLimiter;
    }

    /**
     * Backwards-compatible constructor for unit tests without Valkey cache or friend/block repos.
     */
    public UserService(UserRepository userRepository, UserProfileCacheService profileCacheService) {
        this(userRepository, profileCacheService, null, null, null);
    }

    /**
     * Backwards-compatible constructor for unit tests without Valkey cache.
     */
    public UserService(UserRepository userRepository) {
        this(userRepository, null, null, null, null);
    }

    @Transactional(readOnly = true)
    public List<UserSearchResultDTO> searchUsers(String rawQuery, String callerUserId, int limit) {
        if (rateLimiter != null && callerUserId != null) {
            rateLimiter.checkAllowed(
                    "user-search:" + callerUserId,
                    SEARCH_RATE_LIMIT_PER_MINUTE,
                    Duration.ofMinutes(1),
                    "Too many search requests. Please wait a moment and try again.");
        }
        String normalizedQuery = rawQuery == null ? "" : rawQuery.trim().toLowerCase(Locale.ROOT);
        boolean looksLikeEmail = normalizedQuery.contains("@");
        if (normalizedQuery.length() < MIN_SEARCH_QUERY_LENGTH
                || normalizedQuery.length() > MAX_SEARCH_QUERY_LENGTH) {
            throw new IllegalArgumentException(
                    "Search query must be between " + MIN_SEARCH_QUERY_LENGTH
                            + " and " + MAX_SEARCH_QUERY_LENGTH + " characters.");
        }
        if (limit < 1 || limit > MAX_SEARCH_LIMIT) {
            throw new IllegalArgumentException(
                    "Search limit must be between 1 and " + MAX_SEARCH_LIMIT + ".");
        }

        // Fetch slightly more rows if block filtering is active so pagination stays full.
        int fetchSize = userBlockRepository != null ? Math.min(limit + 20, 50) : limit;
        List<User> matched = looksLikeEmail
                ? userRepository.searchByExactEmailExcludingUser(normalizedQuery, callerUserId, PageRequest.of(0, fetchSize))
                : userRepository.searchByNameExcludingUser(normalizedQuery, callerUserId, PageRequest.of(0, fetchSize));

        Set<String> blockedIds = (userBlockRepository != null && callerUserId != null)
                ? new HashSet<>(userBlockRepository.findAllBlockedCounterpartIds(callerUserId))
                : Set.of();

        return matched.stream()
                .filter(user -> !blockedIds.contains(user.getUserId()))
                .limit(limit)
                .map(user -> {
                    boolean isFriend = friendshipRepository != null
                            && callerUserId != null
                            && friendshipRepository.existsById(FriendshipId.canonical(callerUserId, user.getUserId()));
                    // Privacy: never expose email of non-friends in search results.
                    String visibleEmail = isFriend ? user.getEmail() : null;
                    return new UserSearchResultDTO(
                            user.getUserId(),
                            user.getFullName(),
                            visibleEmail,
                            user.getProfileImage());
                })
                .toList();
    }

    @Transactional(readOnly = true)
    public List<UserSearchResultDTO> getUsersByIds(Collection<String> rawUserIds) {
        if (rawUserIds == null || rawUserIds.isEmpty()) {
            return List.of();
        }
        Set<String> uniqueIds = new LinkedHashSet<>();
        for (String rawId : rawUserIds) {
            if (rawId != null && !rawId.isBlank()) {
                uniqueIds.add(rawId.trim());
            }
        }
        if (uniqueIds.isEmpty()) {
            return List.of();
        }
        if (uniqueIds.size() > MAX_BATCH_LOOKUP_SIZE) {
            throw new IllegalArgumentException(
                    "A maximum of " + MAX_BATCH_LOOKUP_SIZE + " userIds may be requested at once.");
        }
        if (profileCacheService == null) {
            return userRepository.findAllById(uniqueIds).stream()
                    .map(user -> new UserSearchResultDTO(
                            user.getUserId(),
                            user.getFullName(),
                            user.getEmail(),
                            user.getProfileImage()))
                    .toList();
        }

        List<UserSearchResultDTO> results = new java.util.ArrayList<>(uniqueIds.size());
        Set<String> missingIds = new LinkedHashSet<>();
        for (String id : uniqueIds) {
            var cached = profileCacheService.get(id);
            if (cached.isPresent()) {
                results.add(cached.get().toSearchResult());
            } else {
                missingIds.add(id);
            }
        }
        if (!missingIds.isEmpty()) {
            List<UserSearchResultDTO> loaded = userRepository.findAllById(missingIds).stream()
                    .map(user -> new UserSearchResultDTO(
                            user.getUserId(),
                            user.getFullName(),
                            user.getEmail(),
                            user.getProfileImage()))
                    .toList();
            for (UserSearchResultDTO item : loaded) {
                profileCacheService.put(item);
                results.add(item);
            }
        }
        return results;
    }

    @Transactional(readOnly = true)
    public UserResponseDTO getUserById(String userId) {
        return toResponse(requireUser(userId));
    }

    @Transactional
    public UserResponseDTO createUser(String authenticatedUserId, UserCreateRequestDTO request) {
        return createUserWithAccountType(authenticatedUserId, request, null);
    }

    /**
     * Internal creation path used by mutually authenticated Auth -> User gRPC sync.
     * Never exposed to public REST request bodies.
     */
    @Transactional
    public UserResponseDTO createUserWithAccountType(
            String authenticatedUserId,
            UserCreateRequestDTO request,
            AccountType accountType) {
        if (userRepository.existsById(authenticatedUserId)) {
            throw new UserAlreadyExistsException(authenticatedUserId);
        }

        userRepository.findByEmail(request.email())
                .ifPresent(existing -> {
                    throw new EmailAlreadyInUseException(request.email());
                });

        User user = new User();
        user.setUserId(authenticatedUserId);
        user.setFullName(request.fullName());
        user.setEmail(request.email());
        user.setBio(request.bio());
        user.setProfileImage(request.profileImage());
        user.setAccountType(accountType);
        try {
            return toResponse(userRepository.saveAndFlush(user));
        } catch (DataIntegrityViolationException ex) {
            if (isPrimaryKeyConflict(ex)) {
                throw new UserAlreadyExistsException(authenticatedUserId);
            }
            throw ex;
        }
    }

    /**
     * Idempotently backfills or updates account_type from trusted Auth Service sync.
     * Never overwrites an existing valid accountType with NULL, and preserves DOB-derived
     * classification when dateOfBirth is stored locally.
     */
    @Transactional
    public void syncAccountTypeIfPresent(String userId, AccountType incomingAccountType) {
        if (userId == null || userId.isBlank() || incomingAccountType == null) {
            return;
        }
        userRepository.findById(userId).ifPresent(existing -> {
            if (existing.getDateOfBirth() != null) {
                return;
            }
            if (existing.getAccountType() != incomingAccountType) {
                existing.setAccountType(incomingAccountType);
                userRepository.save(existing);
                if (profileCacheService != null) {
                    profileCacheService.evict(userId);
                }
            }
        });
    }

    @Transactional
    public UserResponseDTO updateUser(String userId, UserUpdateRequestDTO request) {
        User user = requireUser(userId);
        // Null means "leave unchanged" (see UserUpdateRequestDTO).
        if (request.fullName() != null) {
            user.setFullName(request.fullName());
        }
        if (request.bio() != null) {
            user.setBio(request.bio());
        }
        if (request.profileImage() != null) {
            user.setProfileImage(request.profileImage());
        }
        UserResponseDTO updated = toResponse(userRepository.save(user));
        if (profileCacheService != null) {
            profileCacheService.evict(userId);
        }
        return updated;
    }

    private boolean isPrimaryKeyConflict(DataIntegrityViolationException ex) {
        Throwable current = ex;
        while (current != null) {
            if (current instanceof ConstraintViolationException cve) {
                String sqlState = cve.getSQLState();
                String constraintName = cve.getConstraintName();
                if (constraintName != null
                        && (sqlState == null || POSTGRES_UNIQUE_VIOLATION_SQL_STATE.equals(sqlState))) {
                    String normalized = constraintName.replace("\"", "").toLowerCase(Locale.ROOT);
                    if (normalized.equals(PRIMARY_KEY_CONSTRAINT)
                            || normalized.endsWith("." + PRIMARY_KEY_CONSTRAINT)) {
                        return true;
                    }
                }
            }
            current = current.getCause();
        }
        return false;
    }

    private User requireUser(String userId) {
        return userRepository.findById(userId)
                .orElseThrow(() -> new UserNotFoundException(userId));
    }

    private UserResponseDTO toResponse(User user) {
        // Dynamically re-evaluate accountType from dateOfBirth so turning 18 immediately transitions MINOR -> MAJOR.
        var effectiveType = user.getDateOfBirth() != null
                ? AccountAgeClassifier.classifyOrNull(user.getDateOfBirth())
                : user.getAccountType();
        return new UserResponseDTO(
                user.getUserId(),
                user.getFullName(),
                user.getEmail(),
                user.getBio(),
                user.getProfileImage(),
                effectiveType);
    }
}
