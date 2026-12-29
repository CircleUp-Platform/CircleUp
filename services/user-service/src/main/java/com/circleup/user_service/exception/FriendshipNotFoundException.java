package com.circleup.user_service.exception;

/**
 * Raised when trying to unfriend a pair that has no accepted friendship.
 */
public class FriendshipNotFoundException extends RuntimeException {

    public FriendshipNotFoundException(String otherUserId) {
        super("No accepted friendship found with user: " + otherUserId);
    }
}
