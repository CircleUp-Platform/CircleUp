package com.circleup.user_service.repository;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.circleup.user_service.entity.UserBlock;
import com.circleup.user_service.entity.UserBlockId;

public interface UserBlockRepository extends JpaRepository<UserBlock, UserBlockId> {

    List<UserBlock> findByIdBlockerUserIdOrderByCreatedAtDesc(String blockerUserId);

    @Query("""
            SELECT COUNT(b) > 0 FROM UserBlock b
            WHERE (b.id.blockerUserId = :userA AND b.id.blockedUserId = :userB)
               OR (b.id.blockerUserId = :userB AND b.id.blockedUserId = :userA)
            """)
    boolean existsBetween(@Param("userA") String userA, @Param("userB") String userB);

    @Query("""
            SELECT CASE WHEN b.id.blockerUserId = :userId
                        THEN b.id.blockedUserId
                        ELSE b.id.blockerUserId END
            FROM UserBlock b
            WHERE b.id.blockerUserId = :userId OR b.id.blockedUserId = :userId
            """)
    List<String> findAllBlockedCounterpartIds(@Param("userId") String userId);
}
