package com.circleup.user_service.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

/**
 * Persistent mutual friendship matching {@code user_service.friendships}.
 */
@Entity
@Table(name = "friendships", schema = "user_service")
public class Friendship {

    @EmbeddedId
    private FriendshipId id;

    @Column(name = "source_request_id", length = 36, nullable = false, unique = true)
    private String sourceRequestId;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public Friendship() {
    }

    public Friendship(FriendshipId id, String sourceRequestId, Instant createdAt) {
        this.id = id;
        this.sourceRequestId = sourceRequestId;
        this.createdAt = createdAt;
    }

    public FriendshipId getId() {
        return id;
    }

    public void setId(FriendshipId id) {
        this.id = id;
    }

    public String getSourceRequestId() {
        return sourceRequestId;
    }

    public void setSourceRequestId(String sourceRequestId) {
        this.sourceRequestId = sourceRequestId;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public String otherUserId(String callerUserId) {
        return id.getUserLowId().equals(callerUserId) ? id.getUserHighId() : id.getUserLowId();
    }
}
