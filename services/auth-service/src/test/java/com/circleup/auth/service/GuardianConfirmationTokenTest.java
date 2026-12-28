package com.circleup.auth.service;

import com.circleup.auth.dto.GuardianConsentDtos.GuardianTokenInspectResponse;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianTokenRespondResponse;
import com.circleup.auth.exception.RuleConflictException;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.GuardianConsent;
import com.circleup.auth.model.GuardianConsentStatus;
import com.circleup.auth.model.GuardianConsentToken;
import com.circleup.auth.model.GuardianRelationship;
import com.circleup.auth.model.PlatformRole;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.GuardianConsentAuditLogRepository;
import com.circleup.auth.repository.GuardianConsentRepository;
import com.circleup.auth.repository.GuardianConsentTokenRepository;
import com.circleup.auth.security.AccessTokenVersionStore;
import com.circleup.auth.security.RefreshTokenStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class GuardianConfirmationTokenTest {

	@Mock private GuardianConsentRepository consentRepository;
	@Mock private GuardianConsentAuditLogRepository auditLogRepository;
	@Mock private AuthUserRepository authUserRepository;
	@Mock private AccessTokenVersionStore tokenVersionStore;
	@Mock private RefreshTokenStore refreshTokenStore;
	@Mock private GuardianConsentTokenRepository tokenRepository;
	@Mock private GuardianConsentEmailSender emailSender;

	private GuardianConsentService service;

	@BeforeEach
	void setUp() {
		service = new GuardianConsentService(
				consentRepository,
				auditLogRepository,
				authUserRepository,
				tokenVersionStore,
				refreshTokenStore,
				tokenRepository,
				emailSender,
				new UnconfiguredGuardianIdentityProvider()
		);
	}

	@Test
	void createPendingConsentStoresOnlyHashedTokenAndDispatchesEmail() {
		UUID minorId = UUID.randomUUID();
		when(consentRepository.findByMinorUserId(minorId)).thenReturn(Optional.empty());
		when(consentRepository.saveAndFlush(any(GuardianConsent.class))).thenAnswer(inv -> inv.getArgument(0));

		service.createPendingConsent(minorId, "kid@example.com", "parent@example.com", "PARENT");

		ArgumentCaptor<GuardianConsentToken> tokenCaptor = ArgumentCaptor.forClass(GuardianConsentToken.class);
		verify(tokenRepository).save(tokenCaptor.capture());
		GuardianConsentToken savedToken = tokenCaptor.getValue();
		assertThat(savedToken.getTokenHash()).hasSize(64);

		ArgumentCaptor<String> rawTokenCaptor = ArgumentCaptor.forClass(String.class);
		verify(emailSender).sendConfirmationEmail(eq("parent@example.com"), rawTokenCaptor.capture(), eq("PARENT"), anyString(), any());
		assertThat(rawTokenCaptor.getValue()).isNotEqualTo(savedToken.getTokenHash());
		assertThat(GuardianConsentService.sha256Hex(rawTokenCaptor.getValue())).isEqualTo(savedToken.getTokenHash());
	}

	@Test
	void confirmEmailDoesNotActivateMinorOrMarkConsentVerified() {
		UUID consentId = UUID.randomUUID();
		UUID minorId = UUID.randomUUID();
		String raw = "sample-secure-token-value";
		String hash = GuardianConsentService.sha256Hex(raw);

		GuardianConsent consent = new GuardianConsent(
				consentId, minorId, "ghash", "p***@example.com", GuardianRelationship.PARENT,
				GuardianConsentStatus.PENDING, GuardianConsent.METHOD_PENDING_EXTERNAL,
				GuardianConsent.DEFAULT_POLICY_VERSION, Instant.now().plusSeconds(3600), Instant.now()
		);
		GuardianConsentToken token = new GuardianConsentToken(
				UUID.randomUUID(), consentId, minorId, hash, Instant.now().plusSeconds(3600), Instant.now()
		);

		when(tokenRepository.findByTokenHash(hash)).thenReturn(Optional.of(token));
		when(consentRepository.findById(consentId)).thenReturn(Optional.of(consent));
		when(tokenRepository.consumeAtomically(eq(token.getId()), eq("CONFIRMED"), any())).thenReturn(1);
		when(consentRepository.saveAndFlush(any(GuardianConsent.class))).thenAnswer(inv -> inv.getArgument(0));

		GuardianTokenInspectResponse inspect = service.inspectConfirmationToken(raw);
		assertThat(inspect.valid()).isTrue();
		assertThat(inspect.consentNotice()).contains("does NOT activate");

		GuardianTokenRespondResponse resp = service.respondToConfirmationToken(raw, "CONFIRM");
		assertThat(resp.status()).isEqualTo("PENDING");
		assertThat(resp.contactConfirmationStatus()).isEqualTo("CONFIRMED");
		assertThat(resp.legalVerificationStatus()).isEqualTo("PENDING_PROVIDER");
		verify(authUserRepository, never()).saveAndFlush(any());
	}

	@Test
	void expiredUsedOrReplayedTokensAreRejected() {
		UUID consentId = UUID.randomUUID();
		UUID minorId = UUID.randomUUID();
		String raw = "expired-or-replayed";
		String hash = GuardianConsentService.sha256Hex(raw);

		GuardianConsentToken expired = new GuardianConsentToken(
				UUID.randomUUID(), consentId, minorId, hash, Instant.now().minusSeconds(10), Instant.now().minusSeconds(100)
		);
		when(tokenRepository.findByTokenHash(hash)).thenReturn(Optional.of(expired));

		assertThat(service.inspectConfirmationToken(raw).status()).isEqualTo("EXPIRED");
		assertThatThrownBy(() -> service.respondToConfirmationToken(raw, "CONFIRM"))
				.isInstanceOf(RuleConflictException.class);
	}

	@Test
	void concurrentReplayFailsWhenAtomicConsumeReturnsZero() {
		UUID consentId = UUID.randomUUID();
		UUID minorId = UUID.randomUUID();
		String raw = "concurrent-token";
		String hash = GuardianConsentService.sha256Hex(raw);

		GuardianConsent consent = new GuardianConsent(
				consentId, minorId, "ghash", "p***@example.com", GuardianRelationship.PARENT,
				GuardianConsentStatus.PENDING, GuardianConsent.METHOD_PENDING_EXTERNAL,
				GuardianConsent.DEFAULT_POLICY_VERSION, Instant.now().plusSeconds(3600), Instant.now()
		);
		GuardianConsentToken token = new GuardianConsentToken(
				UUID.randomUUID(), consentId, minorId, hash, Instant.now().plusSeconds(3600), Instant.now()
		);
		when(tokenRepository.findByTokenHash(hash)).thenReturn(Optional.of(token));
		when(consentRepository.findById(consentId)).thenReturn(Optional.of(consent));
		when(tokenRepository.consumeAtomically(eq(token.getId()), eq("CONFIRMED"), any())).thenReturn(0);

		assertThatThrownBy(() -> service.respondToConfirmationToken(raw, "CONFIRM"))
				.isInstanceOf(RuleConflictException.class)
				.hasMessageContaining("already been used");
	}

	@Test
	void declineRejectsConsentRevokesTokensAndDisablesMinor() {
		UUID consentId = UUID.randomUUID();
		UUID minorId = UUID.randomUUID();
		String raw = "decline-token";
		String hash = GuardianConsentService.sha256Hex(raw);

		GuardianConsent consent = new GuardianConsent(
				consentId, minorId, "ghash", "p***@example.com", GuardianRelationship.LEGAL_GUARDIAN,
				GuardianConsentStatus.PENDING, GuardianConsent.METHOD_PENDING_EXTERNAL,
				GuardianConsent.DEFAULT_POLICY_VERSION, Instant.now().plusSeconds(3600), Instant.now()
		);
		GuardianConsentToken token = new GuardianConsentToken(
				UUID.randomUUID(), consentId, minorId, hash, Instant.now().plusSeconds(3600), Instant.now()
		);
		AuthUser minor = new AuthUser("kid@example.com", "hashed", PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(minor, "id", minorId);
		minor.setEnabled(false);
		minor.setMinor(true);

		when(tokenRepository.findByTokenHash(hash)).thenReturn(Optional.of(token));
		when(consentRepository.findById(consentId)).thenReturn(Optional.of(consent));
		when(tokenRepository.consumeAtomically(eq(token.getId()), eq("DECLINED"), any())).thenReturn(1);
		when(consentRepository.saveAndFlush(any(GuardianConsent.class))).thenAnswer(inv -> inv.getArgument(0));
		when(authUserRepository.findById(minorId)).thenReturn(Optional.of(minor));
		when(authUserRepository.saveAndFlush(any(AuthUser.class))).thenAnswer(inv -> inv.getArgument(0));

		GuardianTokenRespondResponse resp = service.respondToConfirmationToken(raw, "DECLINE");
		assertThat(resp.status()).isEqualTo("REJECTED");
		assertThat(resp.contactConfirmationStatus()).isEqualTo("DECLINED");
		assertThat(minor.isEnabled()).isFalse();
		verify(tokenRepository).revokeActiveForConsent(eq(consentId), any());
		verify(refreshTokenStore).revokeAllForUser(minorId);
	}

	@Test
	void resendRespectsCooldownAndDoesNotLeakMismatch() {
		UUID minorId = UUID.randomUUID();
		AuthUser minor = new AuthUser("kid@example.com", "hashed", PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(minor, "id", minorId);
		minor.setMinor(true);

		GuardianConsent consent = new GuardianConsent(
				UUID.randomUUID(), minorId, GuardianConsentService.sha256Hex("parent@example.com"),
				"p***@example.com", GuardianRelationship.PARENT, GuardianConsentStatus.PENDING,
				GuardianConsent.METHOD_PENDING_EXTERNAL, GuardianConsent.DEFAULT_POLICY_VERSION,
				Instant.now().plusSeconds(3600), Instant.now()
		);
		consent.recordEmailDispatched(Instant.now());

		when(authUserRepository.findByEmailIgnoreCase("kid@example.com")).thenReturn(Optional.of(minor));
		when(consentRepository.findByMinorUserId(minorId)).thenReturn(Optional.of(consent));

		// Cooldown active — suppressed
		service.resendConfirmationEmail("kid@example.com", "parent@example.com");
		verify(emailSender, never()).sendConfirmationEmail(anyString(), anyString(), anyString(), anyString(), any());

		// Wrong guardian email — silently suppressed
		service.resendConfirmationEmail("kid@example.com", "wrong@example.com");
		verify(emailSender, never()).sendConfirmationEmail(anyString(), anyString(), anyString(), anyString(), any());
	}

	@Test
	void registrationEnqueuesTransactionalOutboxWithoutSynchronousSmtpCall() {
		EmailOutboxService outboxService = org.mockito.Mockito.mock(EmailOutboxService.class);
		when(emailSender.isAvailable()).thenReturn(true);
		when(emailSender.buildConfirmUrl(anyString())).thenAnswer(inv -> "http://localhost:5173/guardian-consent/confirm?token=" + inv.getArgument(0));

		GuardianConsentService asyncService = new GuardianConsentService(
				consentRepository, auditLogRepository, authUserRepository,
				tokenVersionStore, refreshTokenStore, tokenRepository, emailSender,
				new UnconfiguredGuardianIdentityProvider(), outboxService
		);

		UUID minorId = UUID.randomUUID();
		when(consentRepository.findByMinorUserId(minorId)).thenReturn(Optional.empty());
		when(consentRepository.saveAndFlush(any(GuardianConsent.class))).thenAnswer(inv -> inv.getArgument(0));

		asyncService.createPendingConsent(minorId, "kid@example.com", "parent@example.com", "PARENT");

		verify(outboxService).enqueueGuardianConsentEmail(eq("parent@example.com"), anyString(), any());
		verify(emailSender, never()).sendConfirmationEmail(anyString(), anyString(), anyString(), anyString(), any());
	}
}
