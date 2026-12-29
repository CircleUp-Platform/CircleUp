package com.circleup.auth.controller;

import com.circleup.auth.dto.PlatformRuleDtos.ResolvedRuleResponse;
import com.circleup.auth.model.RuleScopeType;
import com.circleup.auth.model.RuleValueType;
import com.circleup.auth.service.PlatformRuleService;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class InternalRuleControllerTest {

	@Test
	void failsClosedWhenInternalTokenIsNotConfigured() {
		PlatformRuleService ruleService = mock(PlatformRuleService.class);
		InternalRuleController controller = new InternalRuleController(ruleService, "");
		ResponseEntity<?> res = controller.resolveRule("any", "group-service", "group.size.max", null, null);
		assertThat(res.getStatusCode().value()).isEqualTo(503);
	}

	@Test
	void rejectsInvalidTokenWith401AndDisallowedKeyWith403() {
		PlatformRuleService ruleService = mock(PlatformRuleService.class);
		InternalRuleController controller = new InternalRuleController(ruleService, "secret-token-value");

		assertThat(controller.resolveRule("wrong", "group-service", "group.size.max", null, null)
				.getStatusCode().value()).isEqualTo(401);
		assertThat(controller.resolveRule("secret-token-value", "group-service", "call.participants.max", null, null)
				.getStatusCode().value()).isEqualTo(403);
		assertThat(controller.resolveRule("secret-token-value", "unknown-service", "group.size.max", null, null)
				.getStatusCode().value()).isEqualTo(403);
	}

	@Test
	void allowsAuthorizedCallerToResolvePermittedRule() {
		PlatformRuleService ruleService = mock(PlatformRuleService.class);
		ResolvedRuleResponse expected = new ResolvedRuleResponse(
				"media.image.max_size_bytes", true, RuleScopeType.GLOBAL, null, RuleValueType.LONG, "10485760", 1L
		);
		when(ruleService.resolveRule("media.image.max_size_bytes", null, null)).thenReturn(expected);

		InternalRuleController controller = new InternalRuleController(ruleService, "secret-token-value");
		ResponseEntity<?> res = controller.resolveRule(
				"secret-token-value", "media-service", "media.image.max_size_bytes", null, null
		);
		assertThat(res.getStatusCode().value()).isEqualTo(200);
		assertThat(res.getBody()).isEqualTo(expected);
	}
}
