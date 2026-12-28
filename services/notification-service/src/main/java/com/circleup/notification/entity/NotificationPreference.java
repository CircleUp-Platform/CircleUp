package com.circleup.notification.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "notification_preferences", schema = "notification_service")
public class NotificationPreference {

	@Id
	@Column(name = "user_id", nullable = false, updatable = false)
	private UUID userId;

	@Column(name = "in_app_enabled", nullable = false)
	private boolean inAppEnabled = true;

	@Column(name = "group_events_enabled", nullable = false)
	private boolean groupEventsEnabled = true;

	@Column(name = "expense_events_enabled", nullable = false)
	private boolean expenseEventsEnabled = true;

	@Column(name = "call_events_enabled", nullable = false)
	private boolean callEventsEnabled = true;

	@Column(name = "report_events_enabled", nullable = false)
	private boolean reportEventsEnabled = true;

	@Column(name = "event_events_enabled", nullable = false)
	private boolean eventEventsEnabled = true;

	@Column(name = "security_events_enabled", nullable = false)
	private boolean securityEventsEnabled = true;

	@Column(name = "location_events_enabled", nullable = false)
	private boolean locationEventsEnabled = true;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	protected NotificationPreference() {
	}

	public NotificationPreference(UUID userId, Instant updatedAt) {
		this.userId = userId;
		this.inAppEnabled = true;
		this.groupEventsEnabled = true;
		this.expenseEventsEnabled = true;
		this.callEventsEnabled = true;
		this.reportEventsEnabled = true;
		this.eventEventsEnabled = true;
		this.securityEventsEnabled = true;
		this.locationEventsEnabled = true;
		this.updatedAt = updatedAt;
	}

	public boolean allows(NotificationType type) {
		if (!inAppEnabled) {
			return false;
		}
		return switch (type.getCategory()) {
			case GROUP -> groupEventsEnabled;
			case EXPENSE -> expenseEventsEnabled;
			case CALL -> callEventsEnabled;
			case REPORT -> reportEventsEnabled;
			case EVENT -> eventEventsEnabled;
			case SECURITY -> securityEventsEnabled;
			case LOCATION -> locationEventsEnabled;
		};
	}

	public void update(
			boolean inAppEnabled,
			boolean groupEventsEnabled,
			boolean expenseEventsEnabled,
			boolean callEventsEnabled,
			boolean reportEventsEnabled,
			Instant now
	) {
		update(
				inAppEnabled,
				groupEventsEnabled,
				expenseEventsEnabled,
				callEventsEnabled,
				reportEventsEnabled,
				this.eventEventsEnabled,
				this.securityEventsEnabled,
				this.locationEventsEnabled,
				now
		);
	}

	public void update(
			boolean inAppEnabled,
			boolean groupEventsEnabled,
			boolean expenseEventsEnabled,
			boolean callEventsEnabled,
			boolean reportEventsEnabled,
			boolean eventEventsEnabled,
			boolean securityEventsEnabled,
			Instant now
	) {
		update(
				inAppEnabled,
				groupEventsEnabled,
				expenseEventsEnabled,
				callEventsEnabled,
				reportEventsEnabled,
				eventEventsEnabled,
				securityEventsEnabled,
				this.locationEventsEnabled,
				now
		);
	}

	public void update(
			boolean inAppEnabled,
			boolean groupEventsEnabled,
			boolean expenseEventsEnabled,
			boolean callEventsEnabled,
			boolean reportEventsEnabled,
			boolean eventEventsEnabled,
			boolean securityEventsEnabled,
			boolean locationEventsEnabled,
			Instant now
	) {
		this.inAppEnabled = inAppEnabled;
		this.groupEventsEnabled = groupEventsEnabled;
		this.expenseEventsEnabled = expenseEventsEnabled;
		this.callEventsEnabled = callEventsEnabled;
		this.reportEventsEnabled = reportEventsEnabled;
		this.eventEventsEnabled = eventEventsEnabled;
		this.securityEventsEnabled = securityEventsEnabled;
		this.locationEventsEnabled = locationEventsEnabled;
		this.updatedAt = now;
	}

	public UUID getUserId() {
		return userId;
	}

	public boolean isInAppEnabled() {
		return inAppEnabled;
	}

	public boolean isGroupEventsEnabled() {
		return groupEventsEnabled;
	}

	public boolean isExpenseEventsEnabled() {
		return expenseEventsEnabled;
	}

	public boolean isCallEventsEnabled() {
		return callEventsEnabled;
	}

	public boolean isReportEventsEnabled() {
		return reportEventsEnabled;
	}

	public boolean isEventEventsEnabled() {
		return eventEventsEnabled;
	}

	public boolean isSecurityEventsEnabled() {
		return securityEventsEnabled;
	}

	public boolean isLocationEventsEnabled() {
		return locationEventsEnabled;
	}

	public Instant getUpdatedAt() {
		return updatedAt;
	}
}
