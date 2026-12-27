package com.circleup.event.client;

import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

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
