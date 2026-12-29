package com.circleup.user_service.entity;

import java.io.Serializable;
import java.util.Objects;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

@Embeddable
public class UserBlockId implements Serializable {

    private static final long serialVersionUID = 1L;

    @Column(name = "blocker_user_id", nullable = false)
    private String blockerUserId;

    @Column(name = "blocked_user_id", nullable = false)
    private String blockedUserId;

    public UserBlockId() {
    }

    public UserBlockId(String blockerUserId, String blockedUserId) {
        this.blockerUserId = blockerUserId;
        this.blockedUserId = blockedUserId;
    }

    public String getBlockerUserId() {
        return blockerUserId;
    }

    public String getBlockedUserId() {
        return blockedUserId;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof UserBlockId that)) return false;
        return Objects.equals(blockerUserId, that.blockerUserId)
                && Objects.equals(blockedUserId, that.blockedUserId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(blockerUserId, blockedUserId);
    }
}
