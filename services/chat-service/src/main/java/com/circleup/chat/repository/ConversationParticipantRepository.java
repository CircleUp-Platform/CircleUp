package com.circleup.chat.repository;

import com.circleup.chat.entity.ConversationParticipant;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ConversationParticipantRepository extends JpaRepository<ConversationParticipant, UUID> {

	List<ConversationParticipant> findByUserId(UUID userId);

	List<ConversationParticipant> findByConversationId(UUID conversationId);

	List<ConversationParticipant> findByConversationIdIn(Collection<UUID> conversationIds);

	Optional<ConversationParticipant> findByConversationIdAndUserId(UUID conversationId, UUID userId);

	boolean existsByConversationIdAndUserId(UUID conversationId, UUID userId);
}
