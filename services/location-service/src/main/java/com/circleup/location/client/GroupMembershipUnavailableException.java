package com.circleup.location.client;

/**
 * Thrown when Group Service membership verification cannot be completed (fail-closed -> HTTP 503).
 */
public class GroupMembershipUnavailableException extends RuntimeException {

	public GroupMembershipUnavailableException(String message) {
		super(message);
	}

	public GroupMembershipUnavailableException(String message, Throwable cause) {
		super(message, cause);
	}
}
