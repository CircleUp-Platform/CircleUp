package com.circleup.location.client;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

/**
 * Fail-open publisher for internal Location Service notifications.
 */
public interface NotificationEventPublisher {

	void publishAfterCommit(NotificationPayload payload);

	void publish(NotificationPayload payload);

	record NotificationPayload(
			String recipientUserId,
			String actorUserId,
			NotificationType type,
			String title,
			String body,
			NotificationReferenceType referenceType,
			String referenceId,
			String groupId,
			String dedupKey
	) {
	}
}
