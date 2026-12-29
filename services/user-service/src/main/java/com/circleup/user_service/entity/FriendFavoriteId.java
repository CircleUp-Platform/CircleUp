package com.circleup.user_service.entity;

import java.io.Serializable;
import java.util.Objects;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

@Embeddable
public class FriendFavoriteId implements Serializable {

    private static final long serialVersionUID = 1L;

    @Column(name = "owner_user_id", nullable = false)
    private String ownerUserId;

    @Column(name = "friend_user_id", nullable = false)
    private String friendUserId;

    public FriendFavoriteId() {
    }

    public FriendFavoriteId(String ownerUserId, String friendUserId) {
        this.ownerUserId = ownerUserId;
        this.friendUserId = friendUserId;
    }

    public String getOwnerUserId() {
        return ownerUserId;
    }

    public String getFriendUserId() {
        return friendUserId;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof FriendFavoriteId that)) return false;
        return Objects.equals(ownerUserId, that.ownerUserId)
                && Objects.equals(friendUserId, that.friendUserId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(ownerUserId, friendUserId);
    }
}
