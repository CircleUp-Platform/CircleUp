CREATE TABLE conversations (
    id UUID NOT NULL,
    type VARCHAR(20) NOT NULL,
    group_id UUID,
    direct_user_a UUID,
    direct_user_b UUID,
    created_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_conversations PRIMARY KEY (id),
    CONSTRAINT uq_conversations_group UNIQUE (group_id),
    CONSTRAINT uq_conversations_direct_pair UNIQUE (direct_user_a, direct_user_b),
    CONSTRAINT chk_conversations_type CHECK (type IN ('DIRECT', 'GROUP')),
    CONSTRAINT chk_conversations_shape CHECK (
        (type = 'DIRECT' AND group_id IS NULL AND direct_user_a IS NOT NULL AND direct_user_b IS NOT NULL AND direct_user_a < direct_user_b) OR
        (type = 'GROUP' AND group_id IS NOT NULL AND direct_user_a IS NULL AND direct_user_b IS NULL)
    )
);

CREATE INDEX idx_conversations_updated_at ON conversations (updated_at DESC);

CREATE TABLE conversation_participants (
    id UUID NOT NULL,
    conversation_id UUID NOT NULL,
    user_id UUID NOT NULL,
    joined_at TIMESTAMP WITH TIME ZONE NOT NULL,
    last_read_message_id UUID,
    last_read_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT pk_conversation_participants PRIMARY KEY (id),
    CONSTRAINT uq_conversation_participants_member UNIQUE (conversation_id, user_id),
    CONSTRAINT fk_conversation_participants_conversation FOREIGN KEY (conversation_id)
        REFERENCES conversations (id) ON DELETE CASCADE
);

CREATE INDEX idx_conversation_participants_user ON conversation_participants (user_id, joined_at DESC);

CREATE TABLE messages (
    id UUID NOT NULL,
    conversation_id UUID NOT NULL,
    sender_id UUID NOT NULL,
    content VARCHAR(4000) NOT NULL,
    message_type VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    edited_at TIMESTAMP WITH TIME ZONE,
    deleted_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT pk_messages PRIMARY KEY (id),
    CONSTRAINT fk_messages_conversation FOREIGN KEY (conversation_id)
        REFERENCES conversations (id) ON DELETE CASCADE,
    CONSTRAINT chk_messages_type CHECK (message_type IN ('TEXT', 'SYSTEM'))
);

CREATE INDEX idx_messages_conversation_created ON messages (conversation_id, created_at DESC);
