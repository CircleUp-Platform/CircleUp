package com.circleup.group_service.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.circleup.group_service.entity.GroupMembership;

/** Data access for the group_memberships table. */
public interface GroupMembershipRepository extends JpaRepository<GroupMembership, String> {

    List<GroupMembership> findByGroupId(String groupId);

    Optional<GroupMembership> findByGroupIdAndUserId(String groupId, String userId);

    List<GroupMembership> findByUserId(String userId);

    long countByGroupId(String groupId);

    long countByGroupIdAndRole(String groupId, String role);

    boolean existsByGroupIdAndUserId(String groupId, String userId);

    @Query("SELECT m.groupId, COUNT(m) FROM GroupMembership m WHERE m.groupId IN :groupIds GROUP BY m.groupId")
    List<Object[]> countMembersByGroupIds(@Param("groupIds") List<String> groupIds);
}
