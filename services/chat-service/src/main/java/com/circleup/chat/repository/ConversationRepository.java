package com.circleup.chat.repository;

import com.circleup.chat.entity.Conversation;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ConversationRepository extends JpaRepository<Conversation, UUID> {

	Optional<Conversation> findByDirectUserAAndDirectUserB(UUID directUserA, UUID directUserB);

	Optional<Conversation> findByGroupId(UUID groupId);

	List<Conversation> findByIdInOrderByUpdatedAtDesc(List<UUID> ids);
}
