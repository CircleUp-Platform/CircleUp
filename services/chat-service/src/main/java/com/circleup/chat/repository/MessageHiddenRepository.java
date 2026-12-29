package com.circleup.chat.repository;

import com.circleup.chat.entity.MessageHidden;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface MessageHiddenRepository extends JpaRepository<MessageHidden, UUID> {
	boolean existsByMessageIdAndUserId(UUID messageId, UUID userId);
	List<MessageHidden> findByMessageIdInAndUserId(Collection<UUID> messageIds, UUID userId);
}
