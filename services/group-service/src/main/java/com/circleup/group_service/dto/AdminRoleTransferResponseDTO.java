package com.circleup.group_service.dto;

import com.circleup.group_service.entity.AdminRoleTransfer;
import java.time.Instant;

/**
 * Response body for POST /api/groups/{groupId}/admin-transfer.
 */
public record AdminRoleTransferResponseDTO(
        String transferId,
        String groupId,
        String outgoingAdminUserId,
        String promotedAdminUserId,
        String status,
        Instant deadlineAt,
        Instant resolvedAt
) {
    public static AdminRoleTransferResponseDTO from(AdminRoleTransfer transfer) {
        return new AdminRoleTransferResponseDTO(
                transfer.getTransferId(),
                transfer.getGroupId(),
                transfer.getOutgoingAdminUserId(),
                transfer.getPromotedAdminUserId(),
                transfer.getStatus(),
                transfer.getDeadlineAt(),
                transfer.getResolvedAt()
        );
    }
}
