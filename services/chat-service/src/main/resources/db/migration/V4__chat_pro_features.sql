ALTER TABLE messages
    ADD COLUMN IF NOT EXISTS forwarded BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS pinned_by UUID;

ALTER TABLE conversation_participants
    ADD COLUMN IF NOT EXISTS muted BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS message_reactions (
    id UUID NOT NULL,
    message_id UUID NOT NULL,
    user_id UUID NOT NULL,
    emoji VARCHAR(16) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_message_reactions PRIMARY KEY (id),
    CONSTRAINT fk_message_reactions_message FOREIGN KEY (message_id)
        REFERENCES messages (id) ON DELETE CASCADE,
    CONSTRAINT uq_message_reactions_user_emoji UNIQUE (message_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_message_reactions_message ON message_reactions (message_id);

CREATE TABLE IF NOT EXISTS message_stars (
    id UUID NOT NULL,
    message_id UUID NOT NULL,
    user_id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_message_stars PRIMARY KEY (id),
    CONSTRAINT fk_message_stars_message FOREIGN KEY (message_id)
        REFERENCES messages (id) ON DELETE CASCADE,
    CONSTRAINT uq_message_stars_user UNIQUE (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_message_stars_user ON message_stars (user_id);

CREATE TABLE IF NOT EXISTS message_hidden (
    id UUID NOT NULL,
    message_id UUID NOT NULL,
    user_id UUID NOT NULL,
    hidden_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_message_hidden PRIMARY KEY (id),
    CONSTRAINT fk_message_hidden_message FOREIGN KEY (message_id)
        REFERENCES messages (id) ON DELETE CASCADE,
    CONSTRAINT uq_message_hidden_user UNIQUE (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_message_hidden_user ON message_hidden (user_id);
