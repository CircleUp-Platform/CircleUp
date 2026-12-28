package com.circleup.notification.grpc;

import java.util.UUID;

import com.circleup.grpc.notification.v1.CreateNotificationOutcome;
import com.circleup.grpc.notification.v1.CreateNotificationRequest;
import com.circleup.grpc.notification.v1.CreateNotificationResponse;
import com.circleup.grpc.notification.v1.NotificationServiceGrpc;
import com.circleup.notification.dto.CreateNotificationCommand;
import com.circleup.notification.dto.NotificationCreationResult;
import com.circleup.notification.dto.NotificationResponse;
import com.circleup.notification.entity.NotificationReferenceType;
import com.circleup.notification.entity.NotificationType;
import com.circleup.notification.service.NotificationService;

import io.grpc.Status;
import io.grpc.stub.StreamObserver;
import jakarta.validation.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

/**
 * gRPC adapter for internal notification creation requests.
 * Delegates all persistence, deduplication, and preference logic directly to {@link NotificationService}.
 */
@Service
public class NotificationGrpcService extends NotificationServiceGrpc.NotificationServiceImplBase {

	private static final Logger log = LoggerFactory.getLogger(NotificationGrpcService.class);

	private final NotificationService notificationService;

	public NotificationGrpcService(NotificationService notificationService) {
		this.notificationService = notificationService;
	}

	@Override
	public void createNotification(
			CreateNotificationRequest request,
			StreamObserver<CreateNotificationResponse> responseObserver
	) {
		try {
			CreateNotificationCommand command = toCommand(request);
			NotificationCreationResult result = notificationService.createNotificationWithOutcome(command);

			CreateNotificationResponse response = toResponse(result);
			responseObserver.onNext(response);
			responseObserver.onCompleted();
		} catch (IllegalArgumentException ex) {
			responseObserver.onError(Status.INVALID_ARGUMENT
					.withDescription(ex.getMessage())
					.asRuntimeException());
		} catch (ConstraintViolationException ex) {
			responseObserver.onError(Status.INVALID_ARGUMENT
					.withDescription("Notification request failed validation.")
					.asRuntimeException());
		} catch (DataAccessException ex) {
			log.error("Database failure while handling internal CreateNotification RPC", ex);
			responseObserver.onError(Status.INTERNAL
					.withDescription("Failed to persist notification.")
					.asRuntimeException());
		} catch (RuntimeException ex) {
			log.error("Unexpected failure while handling internal CreateNotification RPC", ex);
			responseObserver.onError(Status.INTERNAL
					.withDescription("Internal notification service error.")
					.asRuntimeException());
		}
	}

	private static CreateNotificationCommand toCommand(CreateNotificationRequest request) {
		if (request == null) {
			throw new IllegalArgumentException("Request must not be null.");
		}

		UUID recipientUserId = parseRequiredUuid(request.getRecipientUserId(), "recipient_user_id");
		UUID actorUserId = parseOptionalUuid(request.getActorUserId(), "actor_user_id");
		NotificationType type = mapNotificationType(request.getType());
		String title = requireNonBlank(request.getTitle(), "title");
		String body = requireNonBlank(request.getBody(), "body");
		NotificationReferenceType referenceType = mapReferenceType(request.getReferenceType());
		UUID referenceId = parseOptionalUuid(request.getReferenceId(), "reference_id");
		UUID groupId = parseOptionalUuid(request.getGroupId(), "group_id");
		String dedupKey = emptyToNull(request.getDedupKey());

		return new CreateNotificationCommand(
				recipientUserId,
				actorUserId,
				type,
				title,
				body,
				referenceType,
				referenceId,
				groupId,
				dedupKey
		);
	}

	private static CreateNotificationResponse toResponse(NotificationCreationResult result) {
		CreateNotificationResponse.Builder builder = CreateNotificationResponse.newBuilder();
		NotificationResponse notification = result.notification();

		switch (result.outcome()) {
			case CREATED -> builder
					.setOutcome(CreateNotificationOutcome.CREATED)
					.setNotificationId(notification.id().toString())
					.setCreatedAt(notification.createdAt().toString())
					.setMessage("Notification created.");
			case DEDUPLICATED -> builder
					.setOutcome(CreateNotificationOutcome.DEDUPLICATED)
					.setNotificationId(notification.id().toString())
					.setCreatedAt(notification.createdAt().toString())
					.setMessage("Notification already existed for deduplication key.");
			case SUPPRESSED_BY_PREFERENCE -> builder
					.setOutcome(CreateNotificationOutcome.SUPPRESSED_BY_PREFERENCE)
					.setMessage("Notification suppressed by recipient preferences.");
		}
		return builder.build();
	}

	private static NotificationType mapNotificationType(com.circleup.grpc.notification.v1.NotificationType protoType) {
		if (protoType == null
				|| protoType == com.circleup.grpc.notification.v1.NotificationType.NOTIFICATION_TYPE_UNSPECIFIED
				|| protoType == com.circleup.grpc.notification.v1.NotificationType.UNRECOGNIZED) {
			throw new IllegalArgumentException("type must be a supported NotificationType.");
		}
		try {
			return NotificationType.valueOf(protoType.name());
		} catch (IllegalArgumentException ex) {
			throw new IllegalArgumentException("Unsupported notification type: " + protoType.name());
		}
	}

	private static NotificationReferenceType mapReferenceType(
			com.circleup.grpc.notification.v1.NotificationReferenceType protoReferenceType
	) {
		if (protoReferenceType == null
				|| protoReferenceType == com.circleup.grpc.notification.v1.NotificationReferenceType.NOTIFICATION_REFERENCE_TYPE_UNSPECIFIED) {
			return null;
		}
		if (protoReferenceType == com.circleup.grpc.notification.v1.NotificationReferenceType.UNRECOGNIZED) {
			throw new IllegalArgumentException("reference_type must be a supported NotificationReferenceType.");
		}
		try {
			return NotificationReferenceType.valueOf(protoReferenceType.name());
		} catch (IllegalArgumentException ex) {
			throw new IllegalArgumentException("Unsupported reference type: " + protoReferenceType.name());
		}
	}

	private static UUID parseRequiredUuid(String value, String fieldName) {
		String trimmed = requireNonBlank(value, fieldName);
		try {
			return UUID.fromString(trimmed);
		} catch (IllegalArgumentException ex) {
			throw new IllegalArgumentException(fieldName + " must be a valid UUID.");
		}
	}

	private static UUID parseOptionalUuid(String value, String fieldName) {
		String normalized = emptyToNull(value);
		if (normalized == null) {
			return null;
		}
		try {
			return UUID.fromString(normalized);
		} catch (IllegalArgumentException ex) {
			throw new IllegalArgumentException(fieldName + " must be a valid UUID.");
		}
	}

	private static String requireNonBlank(String value, String fieldName) {
		if (value == null || value.trim().isEmpty()) {
			throw new IllegalArgumentException(fieldName + " is required.");
		}
		return value.trim();
	}

	private static String emptyToNull(String value) {
		if (value == null) {
			return null;
		}
		String trimmed = value.trim();
		return trimmed.isEmpty() ? null : trimmed;
	}
}
