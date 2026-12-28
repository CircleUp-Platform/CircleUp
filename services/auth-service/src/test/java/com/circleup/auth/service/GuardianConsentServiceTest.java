package com.circleup.auth.service;

import com.circleup.auth.config.JwtProperties;
import com.circleup.auth.dto.AuthResponse;
import com.circleup.auth.dto.GuardianConsentDtos.GuardianConsentResponse;
import com.circleup.auth.dto.GuardianConsentDtos.UserEligibilityResponse;
import com.circleup.auth.dto.RegisterRequest;
import com.circleup.auth.exception.AccountDisabledException;
import com.circleup.auth.exception.InvalidAdminRequestException;
import com.circleup.auth.exception.RuleConflictException;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.GuardianConsent;
import com.circleup.auth.model.GuardianConsentAction;
import com.circleup.auth.model.GuardianConsentAuditLog;
import com.circleup.auth.model.GuardianConsentStatus;
import com.circleup.auth.model.GuardianRelationship;
import com.circleup.auth.model.PlatformRole;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.GuardianConsentAuditLogRepository;
import com.circleup.auth.repository.GuardianConsentRepository;
import com.circleup.auth.security.AccessTokenVersionStore;
import com.circleup.auth.security.JwtService;
import com.circleup.auth.security.RefreshTokenStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class GuardianConsentServiceTest {

	@Mock
	private GuardianConsentRepository consentRepository;
	@Mock
	private GuardianConsentAuditLogRepository auditLogRepository;
	@Mock
	private AuthUserRepository authUserRepository;
	@Mock
	private AccessTokenVersionStore tokenVersionStore;
	@Mock
	private RefreshTokenStore refreshTokenStore;

	private GuardianConsentService service;

	@BeforeEach
	void setUp() {
		service = new GuardianConsentService(
				consentRepository, auditLogRepository, authUserRepository, tokenVersionStore, refreshTokenStore
		);
	}

	@Test
	void createPendingConsentMasksAndHashesContactAndRejectsInvalidOrDuplicate() {
		UUID minorId = UUID.randomUUID();
		when(consentRepository.findByMinorUserId(minorId)).thenReturn(Optional.empty());
		when(consentRepository.saveAndFlush(any(GuardianConsent.class))).thenAnswer(inv -> inv.getArgument(0));

		GuardianConsent created = service.createPendingConsent(minorId, "kid@example.com", "parent@example.com", "PARENT");
		assertThat(created.getStatus()).isEqualTo(GuardianConsentStatus.PENDING);
		assertThat(created.getGuardianContactMasked()).isEqualTo("p***@example.com");
		assertThat(created.getGuardianContactHash()).hasSize(64).doesNotContain("parent@example.com");

		ArgumentCaptor<GuardianConsentAuditLog> audit = ArgumentCaptor.forClass(GuardianConsentAuditLog.class);
		verify(auditLogRepository).save(audit.capture());
		assertThat(audit.getValue().getAction()).isEqualTo(GuardianConsentAction.REQUESTED);

		// Same email as minor rejected
		assertThatThrownBy(() -> service.createPendingConsent(minorId, "kid@example.com", "kid@example.com", "PARENT"))
				.isInstanceOf(InvalidAdminRequestException.class);

		// Missing guardian email rejected
		assertThatThrownBy(() -> service.createPendingConsent(minorId, "kid@example.com", "", "PARENT"))
				.isInstanceOf(InvalidAdminRequestException.class);

		// Duplicate rejected
		when(consentRepository.findByMinorUserId(minorId)).thenReturn(Optional.of(created));
		assertThatThrownBy(() -> service.createPendingConsent(minorId, "kid@example.com", "other@example.com", "LEGAL_GUARDIAN"))
				.isInstanceOf(RuleConflictException.class);
	}

	@Test
	void verifyConsentRequiresEvidenceAndActivatesMinorAccount() {
		UUID consentId = UUID.randomUUID();
		UUID minorId = UUID.randomUUID();
		UUID adminId = UUID.randomUUID();
		GuardianConsent pending = new GuardianConsent(
				consentId, minorId, "hash", "p***@example.com", GuardianRelationship.PARENT,
				GuardianConsentStatus.PENDING, GuardianConsent.METHOD_PENDING_EXTERNAL,
				GuardianConsent.DEFAULT_POLICY_VERSION, Instant.now().plusSeconds(3600), Instant.now()
		);
		AuthUser minor = new AuthUser("kid@example.com", "hashed", PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(minor, "id", minorId);
		minor.setEnabled(false);
		minor.setMinor(true);
		minor.setGuardianConsentStatus("PENDING");

		// Admin cannot verify without evidence reference
		assertThatThrownBy(() -> service.verifyConsent(consentId, adminId, "  ", "toggle"))
				.isInstanceOf(InvalidAdminRequestException.class)
				.hasMessageContaining("evidence");

		when(consentRepository.findById(consentId)).thenReturn(Optional.of(pending));
		when(consentRepository.saveAndFlush(any(GuardianConsent.class))).thenAnswer(inv -> inv.getArgument(0));
		when(authUserRepository.findById(minorId)).thenReturn(Optional.of(minor));
		when(authUserRepository.saveAndFlush(any(AuthUser.class))).thenAnswer(inv -> inv.getArgument(0));

		GuardianConsentResponse verified = service.verifyConsent(consentId, adminId, "DIGILOCKER-REF-123", "Verified");
		assertThat(verified.status()).isEqualTo(GuardianConsentStatus.VERIFIED);
		assertThat(minor.isEnabled()).isTrue();
		assertThat(minor.getGuardianConsentStatus()).isEqualTo("VERIFIED");
		verify(tokenVersionStore).syncUserVersion(minorId, 0L, true);
	}

	@Test
	void revokeConsentDisablesMinorAndInvalidatesSessions() {
		UUID consentId = UUID.randomUUID();
		UUID minorId = UUID.randomUUID();
		UUID actorId = UUID.randomUUID();
		GuardianConsent verified = new GuardianConsent(
				consentId, minorId, "hash", "p***@example.com", GuardianRelationship.LEGAL_GUARDIAN,
				GuardianConsentStatus.VERIFIED, GuardianConsent.METHOD_VERIFIED_EVIDENCE,
				GuardianConsent.DEFAULT_POLICY_VERSION, Instant.now().plusSeconds(3600), Instant.now()
		);
		AuthUser minor = new AuthUser("kid@example.com", "hashed", PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(minor, "id", minorId);
		minor.setEnabled(true);
		minor.setMinor(true);
		minor.setGuardianConsentStatus("VERIFIED");

		when(consentRepository.findById(consentId)).thenReturn(Optional.of(verified));
		when(consentRepository.saveAndFlush(any(GuardianConsent.class))).thenAnswer(inv -> inv.getArgument(0));
		when(authUserRepository.findById(minorId)).thenReturn(Optional.of(minor));
		when(authUserRepository.saveAndFlush(any(AuthUser.class))).thenAnswer(inv -> inv.getArgument(0));

		GuardianConsentResponse revoked = service.revokeConsent(consentId, actorId, "Guardian withdrew consent");
		assertThat(revoked.status()).isEqualTo(GuardianConsentStatus.REVOKED);
		assertThat(revoked.revokedAt()).isNotNull();
		assertThat(minor.isEnabled()).isFalse();
		assertThat(minor.getTokenVersion()).isEqualTo(1L);
		verify(refreshTokenStore).revokeAllForUser(minorId);
		verify(tokenVersionStore).syncUserVersion(minorId, 1L, false);
	}

	@Test
	void authServiceCreatesPendingConsentForUnder18AndBlocksLoginUntilVerified() {
		PasswordEncoder encoder = org.mockito.Mockito.mock(PasswordEncoder.class);
		JwtService jwtService = org.mockito.Mockito.mock(JwtService.class);
		JwtProperties jwtProps = org.mockito.Mockito.mock(JwtProperties.class);
		PlatformRuleService ruleService = org.mockito.Mockito.mock(PlatformRuleService.class);

		when(ruleService.evaluateBoolean("feature.registration.enabled", null, null, true)).thenReturn(true);
		when(ruleService.evaluateBoolean("user.minor.guardian_consent.required", null, null, true)).thenReturn(true);
		when(authUserRepository.existsByEmailIgnoreCase("teen@example.com")).thenReturn(false);
		when(encoder.encode("StrongPass!9")).thenReturn("hashed");
		when(authUserRepository.saveAndFlush(any(AuthUser.class))).thenAnswer(inv -> {
			AuthUser u = inv.getArgument(0);
			ReflectionTestUtils.setField(u, "id", UUID.randomUUID());
			return u;
		});
		when(consentRepository.save(any(GuardianConsent.class))).thenAnswer(inv -> inv.getArgument(0));

		AuthService authService = new AuthService(
				authUserRepository, encoder, jwtService, jwtProps,
				org.mockito.Mockito.mock(com.circleup.auth.security.LoginAttemptTracker.class),
				null, null, null, null, ruleService, service
		);

		LocalDate teenDob = LocalDate.now(ZoneOffset.UTC).minusYears(16);
		AuthResponse response = authService.register(new RegisterRequest(
				"teen@example.com", "StrongPass!9", "Teen User", teenDob, "parent@example.com", "PARENT"
		));
		assertThat(response.accessToken()).isNull();
		assertThat(response.guardianConsentStatus()).isEqualTo("PENDING");

		// Login blocked while consent is pending
		AuthUser pendingMinor = new AuthUser("teen@example.com", "hashed", PlatformRole.ROLE_USER);
		pendingMinor.setEnabled(false);
		pendingMinor.setMinor(true);
		pendingMinor.setGuardianConsentStatus("PENDING");
		when(authUserRepository.findByEmailIgnoreCase("teen@example.com")).thenReturn(Optional.of(pendingMinor));
		when(encoder.matches("StrongPass!9", "hashed")).thenReturn(true);

		assertThatThrownBy(() -> authService.login(new com.circleup.auth.dto.LoginRequest("teen@example.com", "StrongPass!9")))
				.isInstanceOf(AccountDisabledException.class)
				.hasMessageContaining("Guardian consent");
	}

	@Test
	void resolveUserEligibilityCalculatesAgeWithoutExposingDob() {
		UUID userId = UUID.randomUUID();
		AuthUser legacy = new AuthUser("legacy@example.com", "hashed", PlatformRole.ROLE_USER);
		ReflectionTestUtils.setField(legacy, "id", userId);
		when(authUserRepository.findById(userId)).thenReturn(Optional.of(legacy));

		UserEligibilityResponse legacyResp = service.resolveUserEligibility(userId);
		assertThat(legacyResp.hasDob()).isFalse();
		assertThat(legacyResp.ageYears()).isNull();
		assertThat(legacyResp.isMinor()).isFalse();

		legacy.setDateOfBirth(LocalDate.now(ZoneOffset.UTC).minusYears(15));
		UserEligibilityResponse minorResp = service.resolveUserEligibility(userId);
		assertThat(minorResp.hasDob()).isTrue();
		assertThat(minorResp.ageYears()).isEqualTo(15);
		assertThat(minorResp.isMinor()).isTrue();
	}
}
