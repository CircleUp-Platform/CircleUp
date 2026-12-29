package com.circleup.user_service.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

@Entity
@Table(name = "friend_favorites", schema = "user_service")
public class FriendFavorite {

    @EmbeddedId
    private FriendFavoriteId id;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public FriendFavorite() {
    }

    public FriendFavorite(FriendFavoriteId id, Instant createdAt) {
        this.id = id;
        this.createdAt = createdAt;
    }

    public FriendFavoriteId getId() {
        return id;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
