package com.circleup.auth.service;

import com.circleup.auth.dto.PlatformRuleDtos.CreateRuleRequest;
import com.circleup.auth.dto.PlatformRuleDtos.PlatformRuleAuditResponse;
import com.circleup.auth.dto.PlatformRuleDtos.PlatformRuleResponse;
import com.circleup.auth.dto.PlatformRuleDtos.ResolvedRuleResponse;
import com.circleup.auth.dto.PlatformRuleDtos.UpdateRuleRequest;
import com.circleup.auth.dto.RegisterRequest;
import com.circleup.auth.exception.AdminOperationNotAllowedException;
import com.circleup.auth.exception.InvalidAdminRequestException;
import com.circleup.auth.exception.RuleConflictException;
import com.circleup.auth.exception.RuleEvaluationUnavailableException;
import com.circleup.auth.model.PlatformRule;
import com.circleup.auth.model.PlatformRuleAuditLog;
import com.circleup.auth.model.RuleAuditAction;
import com.circleup.auth.model.RuleCategory;
import com.circleup.auth.model.RuleScopeType;
import com.circleup.auth.model.RuleValueType;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.PlatformRuleAuditLogRepository;
import com.circleup.auth.repository.PlatformRuleRepository;
import com.circleup.auth.config.JwtProperties;
import com.circleup.auth.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PlatformRuleServiceTest {

	@Mock
	private PlatformRuleRepository ruleRepository;

	@Mock
	private PlatformRuleAuditLogRepository auditLogRepository;

	private PlatformRuleService service;
	private UUID adminId;

	@BeforeEach
	void setUp() {
		service = new PlatformRuleService(ruleRepository, auditLogRepository);
		adminId = UUID.randomUUID();
	}

	@Test
	void createRulePersistsAuditAndRejectsDuplicateScope() {
		CreateRuleRequest req = new CreateRuleRequest(
				"group.size.max",
				"Max group size",
				"Upper cap on members",
				RuleCategory.GROUP,
				RuleValueType.INTEGER,
				"50",
				true,
				RuleScopeType.GLOBAL,
				null,
				2L,
				500L
		);

		when(ruleRepository.findByKeyAndScope("group.size.max", RuleScopeType.GLOBAL, null))
				.thenReturn(Optional.empty());
		when(ruleRepository.saveAndFlush(any(PlatformRule.class)))
				.thenAnswer(inv -> inv.getArgument(0));

		PlatformRuleResponse created = service.createRule(adminId, req);

		assertThat(created.ruleKey()).isEqualTo("group.size.max");
		assertThat(created.value()).isEqualTo("50");
		assertThat(created.enabled()).isTrue();
		assertThat(created.version()).isEqualTo(1L);

		ArgumentCaptor<PlatformRuleAuditLog> auditCaptor = ArgumentCaptor.forClass(PlatformRuleAuditLog.class);
		verify(auditLogRepository).save(auditCaptor.capture());
		assertThat(auditCaptor.getValue().getAction()).isEqualTo(RuleAuditAction.CREATED);
		assertThat(auditCaptor.getValue().getActorAdminId()).isEqualTo(adminId);
		assertThat(auditCaptor.getValue().getNewValue()).isEqualTo("50");

		// Duplicate rejected with 409 conflict
		when(ruleRepository.findByKeyAndScope("group.size.max", RuleScopeType.GLOBAL, null))
				.thenReturn(Optional.of(mock(PlatformRule.class)));
		assertThatThrownBy(() -> service.createRule(adminId, req))
				.isInstanceOf(RuleConflictException.class);
	}

	@Test
	void createRuleRejectsInvalidValueAndInvalidScopeCombination() {
		CreateRuleRequest badInt = new CreateRuleRequest(
				"group.size.max", "Max", "Desc",
				RuleCategory.GROUP, RuleValueType.INTEGER, "1",
				true, RuleScopeType.GLOBAL, null, 2L, 100L
		);
		assertThatThrownBy(() -> service.createRule(adminId, badInt))
				.isInstanceOf(InvalidAdminRequestException.class)
				.hasMessageContaining("below minimum");

		CreateRuleRequest badBool = new CreateRuleRequest(
				"feature.calls.enabled", "Calls", "Desc",
				RuleCategory.FEATURE, RuleValueType.BOOLEAN, "maybe",
				true, RuleScopeType.GLOBAL, null, null, null
		);
		assertThatThrownBy(() -> service.createRule(adminId, badBool))
				.isInstanceOf(InvalidAdminRequestException.class)
				.hasMessageContaining("true");

		CreateRuleRequest globalWithId = new CreateRuleRequest(
				"group.size.max", "Max", "Desc",
				RuleCategory.GROUP, RuleValueType.INTEGER, "10",
				true, RuleScopeType.GLOBAL, "eu-west", 2L, 100L
		);
		assertThatThrownBy(() -> service.createRule(adminId, globalWithId))
				.isInstanceOf(InvalidAdminRequestException.class)
				.hasMessageContaining("must be empty");

		CreateRuleRequest regionWithoutId = new CreateRuleRequest(
				"group.size.max", "Max", "Desc",
				RuleCategory.GROUP, RuleValueType.INTEGER, "10",
				true, RuleScopeType.REGION, "  ", 2L, 100L
		);
		assertThatThrownBy(() -> service.createRule(adminId, regionWithoutId))
				.isInstanceOf(InvalidAdminRequestException.class)
				.hasMessageContaining("required");
	}

	@Test
	void resolveRuleRespectsOrganizationOverRegionOverGlobalAndIgnoresDisabled() {
		Instant now = Instant.now();
		PlatformRule globalRule = new PlatformRule(UUID.randomUUID(), "group.size.max", "G", "d",
				RuleCategory.GROUP, RuleValueType.INTEGER, "100", true, RuleScopeType.GLOBAL, null, 2L, 1000L, adminId, now);
		PlatformRule regionRule = new PlatformRule(UUID.randomUUID(), "group.size.max", "R", "d",
				RuleCategory.GROUP, RuleValueType.INTEGER, "50", true, RuleScopeType.REGION, "in-south", 2L, 1000L, adminId, now);
		PlatformRule orgRule = new PlatformRule(UUID.randomUUID(), "group.size.max", "O", "d",
				RuleCategory.GROUP, RuleValueType.INTEGER, "20", true, RuleScopeType.ORGANIZATION, "acme", 2L, 1000L, adminId, now);
		PlatformRule disabledOrg = new PlatformRule(UUID.randomUUID(), "group.size.max", "OD", "d",
				RuleCategory.GROUP, RuleValueType.INTEGER, "5", false, RuleScopeType.ORGANIZATION, "disabled-org", 2L, 1000L, adminId, now);

		when(ruleRepository.findAll()).thenReturn(List.of(globalRule, regionRule, orgRule, disabledOrg));

		assertThat(service.resolveRule("group.size.max", "in-south", "acme").value()).isEqualTo("20");
		assertThat(service.resolveRule("group.size.max", "in-south", "acme").matchedScope()).isEqualTo(RuleScopeType.ORGANIZATION);

		// Disabled org rule falls back to region
		assertThat(service.resolveRule("group.size.max", "in-south", "disabled-org").value()).isEqualTo("50");
		assertThat(service.resolveRule("group.size.max", "in-south", "disabled-org").matchedScope()).isEqualTo(RuleScopeType.REGION);

		// Unknown region falls back to global
		assertThat(service.resolveRule("group.size.max", "us-east", null).value()).isEqualTo("100");
		assertThat(service.resolveRule("group.size.max", "us-east", null).matchedScope()).isEqualTo(RuleScopeType.GLOBAL);
	}

	@Test
	void updateAndToggleInvalidateCacheImmediatelyAndRecordHistory() {
		Instant now = Instant.now();
		UUID ruleId = UUID.randomUUID();
		PlatformRule rule = new PlatformRule(ruleId, "feature.registration.enabled", "Reg", "Allow signup",
				RuleCategory.FEATURE, RuleValueType.BOOLEAN, "true", true, RuleScopeType.GLOBAL, null, null, null, adminId, now);

		when(ruleRepository.findAll()).thenReturn(List.of(rule));
		when(ruleRepository.findById(ruleId)).thenReturn(Optional.of(rule));
		when(ruleRepository.saveAndFlush(any(PlatformRule.class))).thenAnswer(inv -> inv.getArgument(0));

		// Warm cache with true
		assertThat(service.evaluateBoolean("feature.registration.enabled", null, null, true)).isTrue();

		// Update to false — must invalidate cache immediately without restart
		PlatformRuleResponse updated = service.updateRule(adminId, ruleId,
				new UpdateRuleRequest("Reg", "Allow signup", "false", null, null));
		assertThat(updated.version()).isEqualTo(2L);
		assertThat(service.evaluateBoolean("feature.registration.enabled", null, null, true)).isFalse();

		// Disable rule — must return defaultWhenUnset (no enabled match)
		PlatformRuleResponse disabled = service.updateRuleStatus(adminId, ruleId, false);
		assertThat(disabled.enabled()).isFalse();
		assertThat(disabled.version()).isEqualTo(3L);
		ResolvedRuleResponse resolved = service.resolveRule("feature.registration.enabled", null, null);
		assertThat(resolved.matched()).isFalse();

		when(auditLogRepository.findAllByRuleIdOrderByCreatedAtDesc(ruleId)).thenReturn(List.of(
				new PlatformRuleAuditLog(UUID.randomUUID(), ruleId, rule.getRuleKey(), RuleScopeType.GLOBAL, null,
						RuleAuditAction.DISABLED, "false", "false", true, false, 3L, adminId, Instant.now())
		));
		List<PlatformRuleAuditResponse> history = service.getRuleHistory(ruleId);
		assertThat(history).hasSize(1);
		assertThat(history.get(0).action()).isEqualTo(RuleAuditAction.DISABLED);
	}

	@Test
	void ruleDatabaseFailureFailsClosed() {
		when(ruleRepository.findAll()).thenThrow(new DataAccessResourceFailureException("DB down"));
		assertThatThrownBy(() -> service.evaluateBoolean("feature.registration.enabled", null, null, true))
				.isInstanceOf(RuleEvaluationUnavailableException.class)
				.hasMessageContaining("temporarily unavailable");
	}

	@Test
	void authServiceEnforcesFeatureRegistrationEnabledServerSide() {
		AuthUserRepository userRepo = mock(AuthUserRepository.class);
		PasswordEncoder encoder = mock(PasswordEncoder.class);
		JwtService jwtService = mock(JwtService.class);
		JwtProperties jwtProps = mock(JwtProperties.class);
		PlatformRuleService mockRules = mock(PlatformRuleService.class);

		when(mockRules.evaluateBoolean("feature.registration.enabled", null, null, true)).thenReturn(false);

		AuthService authService = new AuthService(
				userRepo, encoder, jwtService, jwtProps, null, null, null, null, null, mockRules
		);

		assertThatThrownBy(() -> authService.register(new RegisterRequest("blocked@example.test", "StrongPass!9")))
				.isInstanceOf(AdminOperationNotAllowedException.class)
				.hasMessageContaining("disabled by platform policy");
	}

	@Test
	void authServiceEnforcesUnder18MinimumAgeRuleAndRejectsMissingOrInvalidDob() {
		AuthUserRepository userRepo = mock(AuthUserRepository.class);
		PasswordEncoder encoder = mock(PasswordEncoder.class);
		JwtService jwtService = mock(JwtService.class);
		JwtProperties jwtProps = mock(JwtProperties.class);
		PlatformRuleService mockRules = mock(PlatformRuleService.class);

		when(mockRules.evaluateBoolean("feature.registration.enabled", null, null, true)).thenReturn(true);
		when(mockRules.resolveRule("user.registration.min_age", null, null))
				.thenReturn(new ResolvedRuleResponse("user.registration.min_age", true, RuleScopeType.GLOBAL, null, RuleValueType.INTEGER, "18", 1L));
		when(mockRules.resolveRule("user.registration.max_age", null, null))
				.thenReturn(new ResolvedRuleResponse("user.registration.max_age", false, null, null, null, null, null));

		AuthService authService = new AuthService(
				userRepo, encoder, jwtService, jwtProps, null, null, null, null, null, mockRules
		);

		LocalDate today = LocalDate.now(ZoneOffset.UTC);

		// Missing DOB rejected when age rule is enabled
		assertThatThrownBy(() -> authService.register(new RegisterRequest("nodob@example.test", "StrongPass!9")))
				.isInstanceOf(AdminOperationNotAllowedException.class)
				.hasMessageContaining("Date of birth is required");

		// Future DOB rejected
		assertThatThrownBy(() -> authService.register(new RegisterRequest("future@example.test", "StrongPass!9", "Future", today.plusDays(1))))
				.isInstanceOf(AdminOperationNotAllowedException.class)
				.hasMessageContaining("Invalid date of birth");

		// Under 18 (17 years old) rejected
		assertThatThrownBy(() -> authService.register(new RegisterRequest("minor@example.test", "StrongPass!9", "Minor", today.minusYears(17))))
				.isInstanceOf(AdminOperationNotAllowedException.class)
				.hasMessageContaining("minimum age of 18");
	}

	@Test
	void authServiceAcceptsAdultAndImmediatelyReflectsUpdatedAgeRule() {
		AuthUserRepository userRepo = mock(AuthUserRepository.class);
		PasswordEncoder encoder = mock(PasswordEncoder.class);
		JwtService jwtService = mock(JwtService.class);
		JwtProperties jwtProps = mock(JwtProperties.class);
		PlatformRuleService mockRules = mock(PlatformRuleService.class);

		when(mockRules.evaluateBoolean("feature.registration.enabled", null, null, true)).thenReturn(true);
		when(mockRules.resolveRule("user.registration.min_age", null, null))
				.thenReturn(new ResolvedRuleResponse("user.registration.min_age", true, RuleScopeType.GLOBAL, null, RuleValueType.INTEGER, "18", 1L));
		when(mockRules.resolveRule("user.registration.max_age", null, null))
				.thenReturn(new ResolvedRuleResponse("user.registration.max_age", false, null, null, null, null, null));
		when(userRepo.existsByEmailIgnoreCase("adult@example.test")).thenReturn(false);
		when(encoder.encode("StrongPass!9")).thenReturn("hashed");
		when(userRepo.saveAndFlush(any())).thenAnswer(inv -> {
			com.circleup.auth.model.AuthUser u = inv.getArgument(0);
			org.springframework.test.util.ReflectionTestUtils.setField(u, "id", UUID.randomUUID());
			return u;
		});
		when(jwtService.generateAccessToken(any(), any(), any(Long.class))).thenReturn("jwt");
		when(jwtProps.getAccessTokenExpiration()).thenReturn(java.time.Duration.ofMinutes(15));

		AuthService authService = new AuthService(
				userRepo, encoder, jwtService, jwtProps, null, null, null, null, null, mockRules
		);

		LocalDate today = LocalDate.now(ZoneOffset.UTC);

		// 18+ passes when min_age is 18
		assertThat(authService.register(new RegisterRequest("adult@example.test", "StrongPass!9", "Adult", today.minusYears(18)))).isNotNull();

		// Admin raises min_age to 21 — immediately enforced without restart
		when(mockRules.resolveRule("user.registration.min_age", null, null))
				.thenReturn(new ResolvedRuleResponse("user.registration.min_age", true, RuleScopeType.GLOBAL, null, RuleValueType.INTEGER, "21", 2L));
		assertThatThrownBy(() -> authService.register(new RegisterRequest("youngadult@example.test", "StrongPass!9", "Young", today.minusYears(18))))
				.isInstanceOf(AdminOperationNotAllowedException.class)
				.hasMessageContaining("minimum age of 21");
	}
}
