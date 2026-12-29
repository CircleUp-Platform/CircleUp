package com.circleup.user_service.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.circleup.user_service.entity.FriendRequest;
import com.circleup.user_service.entity.FriendRequestStatus;

import jakarta.persistence.LockModeType;

/**
 * Data-access interface for {@code user_service.friend_requests}.
 */
public interface FriendRequestRepository extends JpaRepository<FriendRequest, String> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT r FROM FriendRequest r WHERE r.requestId = :requestId")
    Optional<FriendRequest> findByIdForUpdate(@Param("requestId") String requestId);

    @Query("""
            SELECT r FROM FriendRequest r
            WHERE r.status = com.circleup.user_service.entity.FriendRequestStatus.PENDING
              AND ((r.senderUserId = :userA AND r.receiverUserId = :userB)
                OR (r.senderUserId = :userB AND r.receiverUserId = :userA))
            """)
    Optional<FriendRequest> findPendingBetween(
            @Param("userA") String userA,
            @Param("userB") String userB);

    List<FriendRequest> findByReceiverUserIdAndStatusOrderByCreatedAtDesc(
            String receiverUserId,
            FriendRequestStatus status,
            Pageable pageable);

    List<FriendRequest> findBySenderUserIdAndStatusOrderByCreatedAtDesc(
            String senderUserId,
            FriendRequestStatus status,
            Pageable pageable);
}
