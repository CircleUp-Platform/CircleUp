package com.circleup.user_service.exception;

/**
 * Raised when a friend request or friendship operation conflicts with existing state
 * (HTTP 409). Carries an explicit machine-readable error code.
 */
public class FriendRequestConflictException extends RuntimeException {

    private final String code;

    public FriendRequestConflictException(String code, String message) {
        super(message);
        this.code = code;
    }

    public String getCode() {
        return code;
    }
}
