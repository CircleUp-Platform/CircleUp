package com.circleup.user_service.exception;

/**
 * Raised when a friend request ID does not exist.
 */
public class FriendRequestNotFoundException extends RuntimeException {

    public FriendRequestNotFoundException(String requestId) {
        super("Friend request not found: " + requestId);
    }
}
