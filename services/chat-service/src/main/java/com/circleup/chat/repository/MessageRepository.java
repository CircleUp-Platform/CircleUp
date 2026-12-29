package com.circleup.chat.repository;

import com.circleup.chat.entity.Message;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface MessageRepository extends JpaRepository<Message, UUID> {

	Page<Message> findByConversationIdOrderByCreatedAtDesc(UUID conversationId, Pageable pageable);

	Optional<Message> findTopByConversationIdOrderByCreatedAtDesc(UUID conversationId);

	boolean existsByIdAndConversationId(UUID id, UUID conversationId);

	long countByConversationIdAndSenderIdNot(UUID conversationId, UUID senderId);

	long countByConversationIdAndSenderIdNotAndCreatedAtAfter(UUID conversationId, UUID senderId, Instant after);
}
