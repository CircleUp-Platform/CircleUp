package com.circleup.group_service.repository;

import com.circleup.group_service.entity.AdminRoleTransfer;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface AdminRoleTransferRepository extends JpaRepository<AdminRoleTransfer, String> {

    Optional<AdminRoleTransfer> findByGroupIdAndOutgoingAdminUserId(String groupId, String outgoingAdminUserId);

    List<AdminRoleTransfer> findByStatusAndDeadlineAtLessThanEqual(String status, Instant cutoff);

    List<AdminRoleTransfer> findByGroupIdAndStatus(String groupId, String status);
}
