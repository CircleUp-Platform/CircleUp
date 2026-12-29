package com.circleup.user_service.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import com.circleup.user_service.entity.FriendInviteLink;

public interface FriendInviteLinkRepository extends JpaRepository<FriendInviteLink, String> {

    List<FriendInviteLink> findByOwnerUserIdOrderByCreatedAtDesc(String ownerUserId);

    Optional<FriendInviteLink> findByTokenHash(String tokenHash);
}
