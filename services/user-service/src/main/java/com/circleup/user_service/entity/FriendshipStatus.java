package com.circleup.user_service.entity;

/**
 * Relationship state evaluated from the authenticated caller's perspective.
 */
public enum FriendshipStatus {
    NONE,
    REQUEST_SENT,
    REQUEST_RECEIVED,
    FRIENDS
}
