package com.circleup.user_service.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

@Entity
@Table(name = "user_blocks", schema = "user_service")
public class UserBlock {

    @EmbeddedId
    private UserBlockId id;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public UserBlock() {
    }

    public UserBlock(UserBlockId id, Instant createdAt) {
        this.id = id;
        this.createdAt = createdAt;
    }

    public UserBlockId getId() {
        return id;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
