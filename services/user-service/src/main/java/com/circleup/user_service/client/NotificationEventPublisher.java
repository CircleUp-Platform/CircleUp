package com.circleup.user_service.client;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

/**
 * Best-effort, fail-open publisher for in-app notifications via Notification Service.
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
