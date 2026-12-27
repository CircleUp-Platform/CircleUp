package com.circleup.expense.client;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

/**
 * Publishes best-effort, post-commit notification commands from Expense Service
 * to Notification Service over internal gRPC + mTLS.
 */
public interface NotificationEventPublisher {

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

	void publish(NotificationPayload payload);

	void publishAfterCommit(NotificationPayload payload);
}
