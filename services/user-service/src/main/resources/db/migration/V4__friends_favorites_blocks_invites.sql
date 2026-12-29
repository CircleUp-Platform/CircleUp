-- CircleUp User Service — V4 additive migration
-- Adds per-user friend favorites, bidirectional safety blocks, and expiring
-- friend invite links (storing SHA-256 token hashes only).
-- No existing tables or rows are modified.

CREATE TABLE user_service.friend_favorites (
    owner_user_id  VARCHAR(255) NOT NULL,
    friend_user_id VARCHAR(255) NOT NULL,
    created_at     TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_friend_favorites PRIMARY KEY (owner_user_id, friend_user_id),
    CONSTRAINT fk_friend_favorites_owner FOREIGN KEY (owner_user_id)
        REFERENCES user_service.users (user_id) ON DELETE CASCADE,
    CONSTRAINT fk_friend_favorites_friend FOREIGN KEY (friend_user_id)
        REFERENCES user_service.users (user_id) ON DELETE CASCADE,
    CONSTRAINT chk_friend_favorites_not_self CHECK (owner_user_id <> friend_user_id)
);

CREATE TABLE user_service.user_blocks (
    blocker_user_id VARCHAR(255) NOT NULL,
    blocked_user_id VARCHAR(255) NOT NULL,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_user_blocks PRIMARY KEY (blocker_user_id, blocked_user_id),
    CONSTRAINT fk_user_blocks_blocker FOREIGN KEY (blocker_user_id)
        REFERENCES user_service.users (user_id) ON DELETE CASCADE,
    CONSTRAINT fk_user_blocks_blocked FOREIGN KEY (blocked_user_id)
        REFERENCES user_service.users (user_id) ON DELETE CASCADE,
    CONSTRAINT chk_user_blocks_not_self CHECK (blocker_user_id <> blocked_user_id)
);

CREATE INDEX idx_user_blocks_blocked
    ON user_service.user_blocks (blocked_user_id);

CREATE TABLE user_service.friend_invite_links (
    invite_id     VARCHAR(36)  NOT NULL,
    owner_user_id VARCHAR(255) NOT NULL,
    token_hash    VARCHAR(64)  NOT NULL,
    expires_at    TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked       BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_friend_invite_links PRIMARY KEY (invite_id),
    CONSTRAINT fk_friend_invite_links_owner FOREIGN KEY (owner_user_id)
        REFERENCES user_service.users (user_id) ON DELETE CASCADE,
    CONSTRAINT uq_friend_invite_links_token_hash UNIQUE (token_hash)
);

CREATE INDEX idx_friend_invite_links_owner_created
    ON user_service.friend_invite_links (owner_user_id, created_at DESC);
