package com.circleup.notification.dto;

import java.util.Objects;
import java.util.Optional;

/**
 * Outcome-carrying result for internal notification creation.
 */
public record NotificationCreationResult(
		Outcome outcome,
		NotificationResponse notification
) {
	public enum Outcome {
		CREATED,
		DEDUPLICATED,
		SUPPRESSED_BY_PREFERENCE
	}

	public NotificationCreationResult {
		Objects.requireNonNull(outcome, "outcome must not be null");
		if (outcome == Outcome.SUPPRESSED_BY_PREFERENCE && notification != null) {
			throw new IllegalArgumentException("Suppressed result must not contain a notification.");
		}
		if (outcome != Outcome.SUPPRESSED_BY_PREFERENCE && notification == null) {
			throw new IllegalArgumentException("Non-suppressed result must contain a notification.");
		}
	}

	public static NotificationCreationResult created(NotificationResponse notification) {
		return new NotificationCreationResult(Outcome.CREATED, notification);
	}

	public static NotificationCreationResult deduplicated(NotificationResponse notification) {
		return new NotificationCreationResult(Outcome.DEDUPLICATED, notification);
	}

	public static NotificationCreationResult suppressed() {
		return new NotificationCreationResult(Outcome.SUPPRESSED_BY_PREFERENCE, null);
	}

	public Optional<NotificationResponse> toOptional() {
		return Optional.ofNullable(notification);
	}
}
