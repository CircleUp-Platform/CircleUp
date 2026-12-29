package com.circleup.notification.entity;

public enum NotificationType {
	GROUP_INVITATION(Category.GROUP),
	GROUP_MEMBER_ADDED(Category.GROUP),
	GROUP_MEMBER_REMOVED(Category.GROUP),
	GROUP_ROLE_CHANGED(Category.GROUP),
	EXPENSE_CREATED(Category.EXPENSE),
	EXPENSE_UPDATED(Category.EXPENSE),
	SETTLEMENT_RECORDED(Category.EXPENSE),
	CALL_STARTED(Category.CALL),
	CALL_MISSED(Category.CALL),
	REPORT_SUBMITTED(Category.REPORT),
	REPORT_DECISION(Category.REPORT),
	EVENT_CREATED(Category.EVENT),
	EVENT_UPDATED(Category.EVENT),
	EVENT_CANCELLED(Category.EVENT),
	AUTH_PASSWORD_CHANGED(Category.SECURITY),
	AUTH_ROLE_CHANGED(Category.SECURITY),
	LOCATION_SHARING_STARTED(Category.LOCATION),
	LOCATION_SHARING_STOPPED(Category.LOCATION),
	FRIEND_REQUEST_RECEIVED(Category.GROUP);

	public enum Category {
		GROUP,
		EXPENSE,
		CALL,
		REPORT,
		EVENT,
		SECURITY,
		LOCATION
	}

	private final Category category;

	NotificationType(Category category) {
		this.category = category;
	}

	public Category getCategory() {
		return category;
	}
}
