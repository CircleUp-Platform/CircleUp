-- CircleUp User Service — V3 additive migration
-- Adds friend_requests and normalized mutual friendships tables in user_service schema.
-- No existing tables or rows are modified. No cross-service foreign keys.

CREATE TABLE user_service.friend_requests (
    request_id       VARCHAR(36)  NOT NULL,
    sender_user_id   VARCHAR(255) NOT NULL,
    receiver_user_id VARCHAR(255) NOT NULL,
    status           VARCHAR(20)  NOT NULL,
    created_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    responded_at     TIMESTAMP WITH TIME ZONE NULL,
    CONSTRAINT pk_friend_requests PRIMARY KEY (request_id),
    CONSTRAINT fk_friend_requests_sender FOREIGN KEY (sender_user_id)
        REFERENCES user_service.users (user_id) ON DELETE CASCADE,
    CONSTRAINT fk_friend_requests_receiver FOREIGN KEY (receiver_user_id)
        REFERENCES user_service.users (user_id) ON DELETE CASCADE,
    CONSTRAINT chk_friend_requests_not_self CHECK (sender_user_id <> receiver_user_id),
    CONSTRAINT chk_friend_requests_status CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED'))
);

-- Guarantees at most one PENDING request between any unordered pair of users,
-- preventing duplicate same-direction and simultaneous reverse-direction requests.
CREATE UNIQUE INDEX uq_friend_requests_pending_pair
    ON user_service.friend_requests (
        LEAST(sender_user_id, receiver_user_id),
        GREATEST(sender_user_id, receiver_user_id)
    )
    WHERE status = 'PENDING';

CREATE INDEX idx_friend_requests_receiver_status
    ON user_service.friend_requests (receiver_user_id, status, created_at DESC);

CREATE INDEX idx_friend_requests_sender_status
    ON user_service.friend_requests (sender_user_id, status, created_at DESC);

-- Normalized mutual friendship table. Each accepted pair is stored once with
-- user_low_id < user_high_id and linked to the accepted friend_request row.
CREATE TABLE user_service.friendships (
    user_low_id       VARCHAR(255) NOT NULL,
    user_high_id      VARCHAR(255) NOT NULL,
    source_request_id VARCHAR(36)  NOT NULL,
    created_at        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_friendships PRIMARY KEY (user_low_id, user_high_id),
    CONSTRAINT fk_friendships_user_low FOREIGN KEY (user_low_id)
        REFERENCES user_service.users (user_id) ON DELETE CASCADE,
    CONSTRAINT fk_friendships_user_high FOREIGN KEY (user_high_id)
        REFERENCES user_service.users (user_id) ON DELETE CASCADE,
    CONSTRAINT fk_friendships_source_request FOREIGN KEY (source_request_id)
        REFERENCES user_service.friend_requests (request_id),
    CONSTRAINT uq_friendships_source_request UNIQUE (source_request_id),
    CONSTRAINT chk_friendships_canonical_order CHECK (user_low_id < user_high_id)
);

CREATE INDEX idx_friendships_user_low
    ON user_service.friendships (user_low_id);

CREATE INDEX idx_friendships_user_high
    ON user_service.friendships (user_high_id);
