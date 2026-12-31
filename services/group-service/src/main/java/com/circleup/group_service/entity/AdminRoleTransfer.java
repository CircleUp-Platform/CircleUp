package com.circleup.group_service.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/**
 * Tracks the 48-hour grace period for a MINOR group admin who turned 18 (MAJOR)
 * while serving as the sole admin of a {@link GroupType#MINOR_ONLY} group.
 */
@Entity
@Table(name = "admin_role_transfers", schema = "group_service")
public class AdminRoleTransfer {

    public static final String STATUS_PENDING = "PENDING";
    public static final String STATUS_TRANSFERRED = "TRANSFERRED";
    public static final String STATUS_AUTO_PROMOTED = "AUTO_PROMOTED";
    public static final String STATUS_GROUP_DELETED = "GROUP_DELETED";
    public static final String STATUS_CANCELLED = "CANCELLED";

    @Id
    private String transferId;

    private String groupId;
    private String outgoingAdminUserId;
    private String status;
    private Instant deadlineAt;
    private String promotedAdminUserId;
    private Instant createdAt;
    private Instant resolvedAt;

    public AdminRoleTransfer() {
    }

    public String getTransferId() { return transferId; }
    public void setTransferId(String transferId) { this.transferId = transferId; }

    public String getGroupId() { return groupId; }
    public void setGroupId(String groupId) { this.groupId = groupId; }

    public String getOutgoingAdminUserId() { return outgoingAdminUserId; }
    public void setOutgoingAdminUserId(String outgoingAdminUserId) { this.outgoingAdminUserId = outgoingAdminUserId; }

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }

    public Instant getDeadlineAt() { return deadlineAt; }
    public void setDeadlineAt(Instant deadlineAt) { this.deadlineAt = deadlineAt; }

    public String getPromotedAdminUserId() { return promotedAdminUserId; }
    public void setPromotedAdminUserId(String promotedAdminUserId) { this.promotedAdminUserId = promotedAdminUserId; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }

    public Instant getResolvedAt() { return resolvedAt; }
    public void setResolvedAt(Instant resolvedAt) { this.resolvedAt = resolvedAt; }
}
