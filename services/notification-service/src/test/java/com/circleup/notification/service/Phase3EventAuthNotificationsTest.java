package com.circleup.notification.service;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.circleup.notification.dto.CreateNotificationCommand;
import com.circleup.notification.dto.NotificationCreationResult;
import com.circleup.notification.dto.NotificationCreationResult.Outcome;
import com.circleup.notification.entity.Notification;
import com.circleup.notification.entity.NotificationPreference;
import com.circleup.notification.entity.NotificationReferenceType;
import com.circleup.notification.entity.NotificationType;
import com.circleup.notification.repository.NotificationPreferenceRepository;
import com.circleup.notification.repository.NotificationRepository;

import jakarta.validation.Validation;
import jakarta.validation.Validator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Phase3EventAuthNotificationsTest {

	private NotificationRepository notificationRepository;
	private NotificationPreferenceRepository preferenceRepository;
	private NotificationService notificationService;
	private final Instant fixedNow = Instant.parse("2026-12-27T06:00:00Z");

	@BeforeEach
	void setUp() {
		notificationRepository = mock(NotificationRepository.class);
		preferenceRepository = mock(NotificationPreferenceRepository.class);
		Validator validator = Validation.buildDefaultValidatorFactory().getValidator();
		notificationService = new NotificationService(
				notificationRepository, preferenceRepository, validator, Clock.fixed(fixedNow, ZoneOffset.UTC));
	}

	@Test
	void suppressesEventNotificationWhenEventPreferenceDisabled() {
		UUID userId = UUID.randomUUID();
		NotificationPreference pref = new NotificationPreference(userId, fixedNow);
		pref.update(true, true, true, true, true, false, true, fixedNow);

		when(notificationRepository.findByDedupKey(any())).thenReturn(Optional.empty());
		when(preferenceRepository.findById(userId)).thenReturn(Optional.of(pref));

		NotificationCreationResult result = notificationService.createNotificationWithOutcome(new CreateNotificationCommand(
				userId, UUID.randomUUID(), NotificationType.EVENT_UPDATED,
				"Event updated", "An event you participate in has been updated.",
				NotificationReferenceType.EVENT, UUID.randomUUID(), UUID.randomUUID(),
				"EVENT_UPDATED:e1:u1:123"
		));

		assertThat(result.outcome()).isEqualTo(Outcome.SUPPRESSED_BY_PREFERENCE);
		verify(notificationRepository, never()).saveAndFlush(any());
	}

	@Test
	void suppressesAuthNotificationWhenSecurityPreferenceDisabled() {
		UUID userId = UUID.randomUUID();
		NotificationPreference pref = new NotificationPreference(userId, fixedNow);
		pref.update(true, true, true, true, true, true, false, fixedNow);

		when(notificationRepository.findByDedupKey(any())).thenReturn(Optional.empty());
		when(preferenceRepository.findById(userId)).thenReturn(Optional.of(pref));

		NotificationCreationResult result = notificationService.createNotificationWithOutcome(new CreateNotificationCommand(
				userId, userId, NotificationType.AUTH_PASSWORD_CHANGED,
				"Password changed", "Your account password was changed.",
				NotificationReferenceType.AUTH, userId, null,
				"AUTH_PASSWORD_CHANGED:u1:123"
		));

		assertThat(result.outcome()).isEqualTo(Outcome.SUPPRESSED_BY_PREFERENCE);
		verify(notificationRepository, never()).saveAndFlush(any());
	}

	@Test
	void persistsEventAndAuthNotificationsWhenPreferencesEnabled() {
		UUID userId = UUID.randomUUID();
		UUID eventId = UUID.randomUUID();
		when(notificationRepository.findByDedupKey(any())).thenReturn(Optional.empty());
		when(preferenceRepository.findById(userId)).thenReturn(Optional.empty());
		when(notificationRepository.saveAndFlush(any(Notification.class))).thenAnswer(inv -> inv.getArgument(0));

		NotificationCreationResult eventResult = notificationService.createNotificationWithOutcome(new CreateNotificationCommand(
				userId, UUID.randomUUID(), NotificationType.EVENT_CANCELLED,
				"Event cancelled", "An event you participate in has been cancelled.",
				NotificationReferenceType.EVENT, eventId, UUID.randomUUID(),
				"EVENT_CANCELLED:" + eventId + ":" + userId
		));
		NotificationCreationResult authResult = notificationService.createNotificationWithOutcome(new CreateNotificationCommand(
				userId, userId, NotificationType.AUTH_ROLE_CHANGED,
				"Account role updated", "Your account role has been updated by an administrator.",
				NotificationReferenceType.AUTH, userId, null,
				"AUTH_ROLE_CHANGED:" + userId + ":ROLE_ADMIN:123"
		));

		assertThat(eventResult.outcome()).isEqualTo(Outcome.CREATED);
		assertThat(authResult.outcome()).isEqualTo(Outcome.CREATED);
	}
}
