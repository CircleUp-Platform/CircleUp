package com.circleup.auth.controller;

import com.circleup.auth.model.RuleCategory;
import com.circleup.auth.model.RuleScopeType;
import com.circleup.auth.service.PlatformRuleService;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.RequestMapping;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AdminRuleControllerSecurityTest {

	@Test
	void controllerIsAdminProtectedAndMappedUnderApiAdminRules() {
		PreAuthorize preAuth = AdminRuleController.class.getAnnotation(PreAuthorize.class);
		assertThat(preAuth).isNotNull();
		assertThat(preAuth.value()).isEqualTo("hasRole('ADMIN')");

		RequestMapping mapping = AdminRuleController.class.getAnnotation(RequestMapping.class);
		assertThat(mapping).isNotNull();
		assertThat(mapping.value()).containsExactly("/api/admin/rules");
	}

	@Test
	void listRulesDelegatesFiltersCleanly() {
		PlatformRuleService ruleService = mock(PlatformRuleService.class);
		when(ruleService.listRules(RuleCategory.GROUP, RuleScopeType.GLOBAL, null, true, "size"))
				.thenReturn(List.of());

		AdminRuleController controller = new AdminRuleController(ruleService);
		var response = controller.listRules(RuleCategory.GROUP, RuleScopeType.GLOBAL, null, true, "size");
		assertThat(response.getStatusCode().value()).isEqualTo(200);
		assertThat(response.getBody()).isEmpty();
	}
}
