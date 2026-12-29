package com.circleup.chat.repository;

import com.circleup.chat.entity.MessageStar;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface MessageStarRepository extends JpaRepository<MessageStar, UUID> {
	Optional<MessageStar> findByMessageIdAndUserId(UUID messageId, UUID userId);
	List<MessageStar> findByMessageIdInAndUserId(Collection<UUID> messageIds, UUID userId);
	boolean existsByMessageIdAndUserId(UUID messageId, UUID userId);
}
