package com.circleup.auth.controller;

import com.circleup.auth.model.AuthAuditEventType;
import com.circleup.auth.model.AuthAuditLog;
import com.circleup.auth.model.AuthAuditOutcome;
import com.circleup.auth.model.AuthUser;
import com.circleup.auth.model.PlatformRole;
import com.circleup.auth.repository.AuthAuditLogRepository;
import com.circleup.auth.repository.AuthUserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ActiveProfiles("test")
class AdminAuditLogsAndMetricsIntegrationTest {

	@Autowired
	private WebApplicationContext context;

	@Autowired
	private AuthUserRepository authUserRepository;

	@Autowired
	private AuthAuditLogRepository auditLogRepository;

	@Autowired
	private PasswordEncoder passwordEncoder;

	@Autowired
	private ObjectMapper objectMapper;

	private MockMvc mockMvc;

	@BeforeEach
	void setUp() {
		mockMvc = MockMvcBuilders.webAppContextSetup(context)
				.apply(springSecurity())
				.build();
		auditLogRepository.deleteAll();
		authUserRepository.deleteAll();
	}

	@Test
	void unauthenticatedReturns401AndRoleUserReturns403ForAuditLogsAndSummary() throws Exception {
		AuthUser member = createUser("member.audit." + System.nanoTime() + "@circleup.test", "MemberPass123!", PlatformRole.ROLE_USER, true);
		String memberToken = loginAndGetAccessToken(member.getEmail(), "MemberPass123!");

		mockMvc.perform(get("/api/admin/audit-logs"))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

		mockMvc.perform(get("/api/admin/users/summary"))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

		mockMvc.perform(get("/api/admin/audit-logs")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("FORBIDDEN"));

		mockMvc.perform(get("/api/admin/users/summary")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("FORBIDDEN"));
	}

	@Test
	void adminCanQueryPaginatedFilteredAuditLogsWithoutSensitiveMetadata() throws Exception {
		AuthUser admin = createUser("admin.audit." + System.nanoTime() + "@circleup.test", "AdminPass123!", PlatformRole.ROLE_ADMIN, true);
		String adminToken = loginAndGetAccessToken(admin.getEmail(), "AdminPass123!");

		UUID actorA = admin.getId();
		UUID actorB = UUID.randomUUID();
		Instant t1 = Instant.parse("2026-12-20T10:00:00Z");
		Instant t2 = Instant.parse("2026-12-21T10:00:00Z");
		Instant t3 = Instant.parse("2026-12-22T10:00:00Z");

		auditLogRepository.saveAndFlush(new AuthAuditLog(
				actorA,
				AuthAuditEventType.ADMIN_USER_DISABLED,
				AuthAuditOutcome.SUCCESS,
				t1,
				"corr-1",
				"127.0.0.1",
				"JUnit",
				"targetUserId=abc;password=should-never-appear;token=secret-tok"
		));
		auditLogRepository.saveAndFlush(new AuthAuditLog(
				actorB,
				AuthAuditEventType.LOGIN_FAILURE,
				AuthAuditOutcome.FAILURE,
				t2,
				"corr-2",
				"127.0.0.2",
				"JUnit",
				"reason=bad_creds"
		));
		auditLogRepository.saveAndFlush(new AuthAuditLog(
				actorA,
				AuthAuditEventType.ADMIN_USER_ROLE_CHANGED,
				AuthAuditOutcome.SUCCESS,
				t3,
				"corr-3",
				"127.0.0.1",
				"JUnit",
				"newRole=ROLE_ADMIN"
		));

		// Filter by eventType + actorId + date range and confirm sensitive keys stripped
		mockMvc.perform(get("/api/admin/audit-logs")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("eventType", "ADMIN_USER_DISABLED")
						.param("actorId", actorA.toString())
						.param("outcome", "SUCCESS")
						.param("from", "2026-12-19T00:00:00Z")
						.param("to", "2026-12-21T00:00:00Z")
						.param("page", "0")
						.param("size", "10"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.items", hasSize(1)))
				.andExpect(jsonPath("$.totalElements").value(1))
				.andExpect(jsonPath("$.items[0].eventType").value("ADMIN_USER_DISABLED"))
				.andExpect(jsonPath("$.items[0].outcome").value("SUCCESS"))
				.andExpect(jsonPath("$.items[0].metadata").value("targetUserId=abc"))
				.andExpect(jsonPath("$.items[0].metadata", not(containsString("password"))))
				.andExpect(jsonPath("$.items[0].metadata", not(containsString("secret-tok"))));

		// Pagination check
		mockMvc.perform(get("/api/admin/audit-logs")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("page", "0")
						.param("size", "2")
						.param("sort", "desc"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.items", hasSize(2)))
				.andExpect(jsonPath("$.hasNext").value(true))
				.andExpect(jsonPath("$.hasPrevious").value(false));

		// Invalid query parameter returns 400
		mockMvc.perform(get("/api/admin/audit-logs")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("outcome", "INVALID_OUTCOME"))
				.andExpect(status().isBadRequest());

		mockMvc.perform(get("/api/admin/audit-logs")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("from", "2026-12-25T00:00:00Z")
						.param("to", "2026-12-20T00:00:00Z"))
				.andExpect(status().isBadRequest());
	}

	@Test
	void adminGetsAccurateUserSummaryCountsWithoutPii() throws Exception {
		AuthUser admin = createUser("admin.sum." + System.nanoTime() + "@circleup.test", "AdminPass123!", PlatformRole.ROLE_ADMIN, true);
		createUser("user1.sum." + System.nanoTime() + "@circleup.test", "UserPass123!", PlatformRole.ROLE_USER, true);
		createUser("user2.sum." + System.nanoTime() + "@circleup.test", "UserPass123!", PlatformRole.ROLE_USER, false);
		createUser("admin2.sum." + System.nanoTime() + "@circleup.test", "AdminPass123!", PlatformRole.ROLE_ADMIN, false);

		String adminToken = loginAndGetAccessToken(admin.getEmail(), "AdminPass123!");

		mockMvc.perform(get("/api/admin/users/summary")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.totalUsers").value(4))
				.andExpect(jsonPath("$.enabledUsers").value(2))
				.andExpect(jsonPath("$.disabledUsers").value(2))
				.andExpect(jsonPath("$.adminUsers").value(2))
				.andExpect(jsonPath("$.email").doesNotExist())
				.andExpect(jsonPath("$.passwordHash").doesNotExist());
	}

	private AuthUser createUser(String email, String rawPassword, PlatformRole role, boolean enabled) {
		AuthUser user = new AuthUser(email, passwordEncoder.encode(rawPassword), role);
		user.setEnabled(enabled);
		user.setEmailVerified(true);
		return authUserRepository.saveAndFlush(user);
	}

	private String loginAndGetAccessToken(String email, String password) throws Exception {
		MvcResult result = mockMvc.perform(post("/api/auth/login")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","password":"%s"}
								""".formatted(email, password)))
				.andExpect(status().isOk())
				.andReturn();
		JsonNode root = objectMapper.readTree(result.getResponse().getContentAsString());
		return root.get("accessToken").asText();
	}
}
