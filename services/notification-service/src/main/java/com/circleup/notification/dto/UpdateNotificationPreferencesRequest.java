package com.circleup.notification.dto;

import jakarta.validation.constraints.NotNull;

public record UpdateNotificationPreferencesRequest(
		@NotNull(message = "inAppEnabled is required")
		Boolean inAppEnabled,
		@NotNull(message = "groupEventsEnabled is required")
		Boolean groupEventsEnabled,
		@NotNull(message = "expenseEventsEnabled is required")
		Boolean expenseEventsEnabled,
		@NotNull(message = "callEventsEnabled is required")
		Boolean callEventsEnabled,
		@NotNull(message = "reportEventsEnabled is required")
		Boolean reportEventsEnabled,
		Boolean eventEventsEnabled,
		Boolean securityEventsEnabled,
		Boolean locationEventsEnabled
) {
	public UpdateNotificationPreferencesRequest(
			Boolean inAppEnabled,
			Boolean groupEventsEnabled,
			Boolean expenseEventsEnabled,
			Boolean callEventsEnabled,
			Boolean reportEventsEnabled
	) {
		this(inAppEnabled, groupEventsEnabled, expenseEventsEnabled, callEventsEnabled, reportEventsEnabled, null, null, null);
	}

	public UpdateNotificationPreferencesRequest(
			Boolean inAppEnabled,
			Boolean groupEventsEnabled,
			Boolean expenseEventsEnabled,
			Boolean callEventsEnabled,
			Boolean reportEventsEnabled,
			Boolean eventEventsEnabled,
			Boolean securityEventsEnabled
	) {
		this(inAppEnabled, groupEventsEnabled, expenseEventsEnabled, callEventsEnabled, reportEventsEnabled, eventEventsEnabled, securityEventsEnabled, null);
	}
}
