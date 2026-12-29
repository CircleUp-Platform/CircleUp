package com.circleup.user_service.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "friend_invite_links", schema = "user_service")
public class FriendInviteLink {

    @Id
    @Column(name = "invite_id", length = 36, nullable = false)
    private String inviteId;

    @Column(name = "owner_user_id", nullable = false)
    private String ownerUserId;

    @Column(name = "token_hash", length = 64, nullable = false, unique = true)
    private String tokenHash;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "revoked", nullable = false)
    private boolean revoked;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public FriendInviteLink() {
    }

    public FriendInviteLink(
            String inviteId,
            String ownerUserId,
            String tokenHash,
            Instant expiresAt,
            boolean revoked,
            Instant createdAt) {
        this.inviteId = inviteId;
        this.ownerUserId = ownerUserId;
        this.tokenHash = tokenHash;
        this.expiresAt = expiresAt;
        this.revoked = revoked;
        this.createdAt = createdAt;
    }

    public String getInviteId() {
        return inviteId;
    }

    public String getOwnerUserId() {
        return ownerUserId;
    }

    public String getTokenHash() {
        return tokenHash;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }

    public boolean isRevoked() {
        return revoked;
    }

    public void setRevoked(boolean revoked) {
        this.revoked = revoked;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
