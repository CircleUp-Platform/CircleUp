package com.circleup.group_service.client;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

/**
 * Publishes best-effort, post-commit notification commands from Group Service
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

    /**
     * Publishes immediately (caller must already be outside any DB transaction/lock).
     */
    void publish(NotificationPayload payload);

    /**
     * Registers publication to run strictly after the active Spring transaction commits.
     * If no transaction synchronization is active, publishes immediately.
     */
    void publishAfterCommit(NotificationPayload payload);
}
