package com.circleup.user_service.entity;

import java.io.Serializable;
import java.util.Objects;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

/**
 * Composite primary key for a normalized mutual friendship ({@code userLowId < userHighId}).
 */
@Embeddable
public class FriendshipId implements Serializable {

    private static final long serialVersionUID = 1L;

    @Column(name = "user_low_id", nullable = false)
    private String userLowId;

    @Column(name = "user_high_id", nullable = false)
    private String userHighId;

    public FriendshipId() {
    }

    public FriendshipId(String userLowId, String userHighId) {
        this.userLowId = userLowId;
        this.userHighId = userHighId;
    }

    /**
     * Builds a canonical pair ID independent of argument order.
     */
    public static FriendshipId canonical(String userIdA, String userIdB) {
        if (userIdA == null || userIdB == null) {
            throw new IllegalArgumentException("User IDs must not be null.");
        }
        if (userIdA.equals(userIdB)) {
            throw new IllegalArgumentException("A user cannot be friends with themselves.");
        }
        return userIdA.compareTo(userIdB) < 0
                ? new FriendshipId(userIdA, userIdB)
                : new FriendshipId(userIdB, userIdA);
    }

    public String getUserLowId() {
        return userLowId;
    }

    public void setUserLowId(String userLowId) {
        this.userLowId = userLowId;
    }

    public String getUserHighId() {
        return userHighId;
    }

    public void setUserHighId(String userHighId) {
        this.userHighId = userHighId;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (!(o instanceof FriendshipId that)) {
            return false;
        }
        return Objects.equals(userLowId, that.userLowId)
                && Objects.equals(userHighId, that.userHighId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(userLowId, userHighId);
    }
}
