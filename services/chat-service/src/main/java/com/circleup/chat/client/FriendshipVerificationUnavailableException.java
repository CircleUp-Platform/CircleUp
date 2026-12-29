package com.circleup.chat.client;

/**
 * Raised when User Service friendship verification cannot be completed (fail closed -> HTTP 503).
 */
public class FriendshipVerificationUnavailableException extends RuntimeException {

	public FriendshipVerificationUnavailableException(String message) {
		super(message);
	}

	public FriendshipVerificationUnavailableException(String message, Throwable cause) {
		super(message, cause);
	}
}
