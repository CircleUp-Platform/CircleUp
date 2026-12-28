package com.circleup.auth.service;

import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import com.circleup.auth.client.NotificationEventPublisher;
import com.circleup.auth.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.auth.config.JwtProperties;
import com.circleup.auth.dto.ChangePasswordRequest;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.PlatformRole;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.security.JwtService;
import com.circleup.auth.security.LoginAttemptTracker;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AuthSecurityNotificationsTest {

	@Test
	void changePasswordEmitsSelfSecurityNotificationWithoutSecrets() {
		AuthUserRepository repo = mock(AuthUserRepository.class);
		PasswordEncoder encoder = new BCryptPasswordEncoder();
		JwtService jwtService = mock(JwtService.class);
		JwtProperties props = new JwtProperties();
		props.setAccessTokenExpiration(Duration.ofMinutes(15));
		NotificationEventPublisher publisher = mock(NotificationEventPublisher.class);

		UUID userId = UUID.randomUUID();
		AuthUser user = new AuthUser("user@example.com", encoder.encode("OldPass123!"), PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(user, "id", userId);
		user.setEnabled(true);
		when(repo.findById(userId)).thenReturn(Optional.of(user));
		when(repo.saveAndFlush(any(AuthUser.class))).thenAnswer(inv -> inv.getArgument(0));

		AuthService authService = new AuthService(
				repo, encoder, jwtService, props,
				new LoginAttemptTracker() {
					@Override public void assertNotBlocked(String ip, String email) {}
					@Override public void recordFailure(String ip, String email) {}
					@Override public void recordSuccess(String ip, String email) {}
				},
				null, null, null, publisher
		);

		authService.changePassword(user.getId(), new ChangePasswordRequest("OldPass123!", "NewStrongPass456!"));

		ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(publisher).publishAfterCommit(captor.capture());
		NotificationPayload payload = captor.getValue();
		assertThat(payload.type()).isEqualTo(NotificationType.AUTH_PASSWORD_CHANGED);
		assertThat(payload.referenceType()).isEqualTo(NotificationReferenceType.AUTH);
		assertThat(payload.allowSelfNotification()).isTrue();
		assertThat(payload.body()).doesNotContain("OldPass123!").doesNotContain("NewStrongPass456!");
		assertThat(payload.dedupKey()).startsWith("AUTH_PASSWORD_CHANGED:" + user.getId() + ":");
	}

	@Test
	void updateUserRoleEmitsSecurityNotificationOnlyWhenRoleChanges() {
		AuthUserRepository repo = mock(AuthUserRepository.class);
		NotificationEventPublisher publisher = mock(NotificationEventPublisher.class);
		AdminUserService adminUserService = new AdminUserService(repo, null, null, publisher);

		UUID adminId = UUID.randomUUID();
		UUID targetId = UUID.randomUUID();
		AuthUser target = new AuthUser("member@example.com", "hashed", PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(target, "id", targetId);
		target.setEnabled(true);
		when(repo.findById(targetId)).thenReturn(Optional.of(target));
		when(repo.saveAndFlush(any(AuthUser.class))).thenAnswer(inv -> inv.getArgument(0));

		adminUserService.updateUserRole(adminId, target.getId(), "ROLE_ADMIN");

		ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(publisher).publishAfterCommit(captor.capture());
		NotificationPayload payload = captor.getValue();
		assertThat(payload.type()).isEqualTo(NotificationType.AUTH_ROLE_CHANGED);
		assertThat(payload.referenceType()).isEqualTo(NotificationReferenceType.AUTH);
		assertThat(payload.recipientUserId()).isEqualTo(target.getId().toString());
		assertThat(payload.actorUserId()).isEqualTo(adminId.toString());
		assertThat(payload.allowSelfNotification()).isTrue();
		assertThat(payload.dedupKey()).startsWith("AUTH_ROLE_CHANGED:" + target.getId() + ":ROLE_ADMIN:");
	}
}
