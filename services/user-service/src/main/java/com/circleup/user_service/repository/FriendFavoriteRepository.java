package com.circleup.user_service.repository;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

import com.circleup.user_service.entity.FriendFavorite;
import com.circleup.user_service.entity.FriendFavoriteId;

public interface FriendFavoriteRepository extends JpaRepository<FriendFavorite, FriendFavoriteId> {

    List<FriendFavorite> findByIdOwnerUserId(String ownerUserId);

    void deleteByIdOwnerUserIdAndIdFriendUserId(String ownerUserId, String friendUserId);
}
