CREATE TABLE location_share_sessions (
    id UUID NOT NULL,
    group_id UUID NOT NULL,
    user_id UUID NOT NULL,
    active_user_id UUID,
    status VARCHAR(20) NOT NULL,
    started_at TIMESTAMP WITH TIME ZONE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    stopped_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_location_share_sessions PRIMARY KEY (id),
    CONSTRAINT uq_location_share_sessions_active UNIQUE (group_id, active_user_id),
    CONSTRAINT chk_location_share_sessions_status CHECK (status IN ('ACTIVE', 'STOPPED', 'EXPIRED')),
    CONSTRAINT chk_location_share_sessions_expiry CHECK (expires_at > started_at),
    CONSTRAINT chk_location_share_sessions_active_marker CHECK (
        (status = 'ACTIVE' AND active_user_id = user_id) OR
        (status <> 'ACTIVE' AND active_user_id IS NULL)
    )
);

CREATE INDEX idx_location_share_sessions_group_status
    ON location_share_sessions (group_id, status, expires_at);

CREATE INDEX idx_location_share_sessions_status_expires
    ON location_share_sessions (status, expires_at);

CREATE INDEX idx_location_share_sessions_user_id
    ON location_share_sessions (user_id, created_at DESC);
