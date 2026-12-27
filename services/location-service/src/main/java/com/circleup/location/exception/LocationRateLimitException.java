package com.circleup.location.exception;

public class LocationRateLimitException extends RuntimeException {
	public LocationRateLimitException(String message) {
		super(message);
	}
}
