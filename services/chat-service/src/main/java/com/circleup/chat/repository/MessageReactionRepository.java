package com.circleup.chat.repository;

import com.circleup.chat.entity.MessageReaction;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface MessageReactionRepository extends JpaRepository<MessageReaction, UUID> {
	List<MessageReaction> findByMessageId(UUID messageId);
	List<MessageReaction> findByMessageIdIn(Collection<UUID> messageIds);
	Optional<MessageReaction> findByMessageIdAndUserIdAndEmoji(UUID messageId, UUID userId, String emoji);
}
