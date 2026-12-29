package com.circleup.user_service.repository;

import java.util.List;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.circleup.user_service.entity.Friendship;
import com.circleup.user_service.entity.FriendshipId;

/**
 * Data-access interface for {@code user_service.friendships}.
 */
public interface FriendshipRepository extends JpaRepository<Friendship, FriendshipId> {

    @Query("""
            SELECT f FROM Friendship f
            WHERE f.id.userLowId = :userId OR f.id.userHighId = :userId
            ORDER BY f.createdAt DESC
            """)
    List<Friendship> findAllByUserId(@Param("userId") String userId, Pageable pageable);
}
