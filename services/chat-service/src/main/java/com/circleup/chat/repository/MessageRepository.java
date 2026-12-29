package com.circleup.chat.repository;

import com.circleup.chat.entity.Message;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface MessageRepository extends JpaRepository<Message, UUID> {

	Page<Message> findByConversationIdOrderByCreatedAtDesc(UUID conversationId, Pageable pageable);

	Optional<Message> findTopByConversationIdOrderByCreatedAtDesc(UUID conversationId);

	boolean existsByIdAndConversationId(UUID id, UUID conversationId);

	long countByConversationIdAndSenderIdNot(UUID conversationId, UUID senderId);

	long countByConversationIdAndSenderIdNotAndCreatedAtAfter(UUID conversationId, UUID senderId, Instant after);

	@Query("""
			SELECT m FROM Message m
			WHERE m.conversationId = :conversationId
			  AND m.deletedAt IS NULL
			  AND LOWER(m.content) LIKE LOWER(CONCAT('%', :query, '%'))
			ORDER BY m.createdAt DESC
			""")
	List<Message> searchInConversation(
			@Param("conversationId") UUID conversationId,
			@Param("query") String query,
			Pageable pageable
	);

	List<Message> findByConversationIdAndDeletedAtIsNullAndMessageTypeInOrderByCreatedAtDesc(
			UUID conversationId,
			Collection<com.circleup.chat.entity.MessageType> types
	);
}
