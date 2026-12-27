package com.circleup.location.storage;

/**
 * Thrown when the ephemeral Redis coordinate store is unavailable.
 */
public class LocationStoreUnavailableException extends RuntimeException {

	public LocationStoreUnavailableException(String message, Throwable cause) {
		super(message, cause);
	}
}
