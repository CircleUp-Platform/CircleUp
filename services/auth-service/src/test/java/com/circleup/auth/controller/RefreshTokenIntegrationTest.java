package com.circleup.auth.controller;

import com.circleup.auth.model.AuthUser;
import com.circleup.auth.repository.AuthUserRepository;
import com.circleup.auth.repository.EmailOutboxRepository;
import com.circleup.auth.service.EmailOutboxCryptoService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class RefreshTokenIntegrationTest {

	private static final String REFRESH_COOKIE_NAME = "circleup_refresh_token";
	private static final String ALLOWED_ORIGIN = "http://localhost:5173";

	@Autowired
	private WebApplicationContext context;

	@Autowired
	private AuthUserRepository authUserRepository;

	@Autowired
	private EmailOutboxRepository outboxRepository;

	@Autowired
	private EmailOutboxCryptoService cryptoService;

	private MockMvc mockMvc;

	@BeforeEach
	void setUp() {
		mockMvc = MockMvcBuilders.webAppContextSetup(context)
				.apply(springSecurity())
				.build();
	}

	@Test
	void registerAndLoginIssueHttpOnlyRefreshCookie() throws Exception {
		mockMvc.perform(post("/api/auth/register")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"refresh.reg@circleup.test","password":"StrongPassword123"}
								"""))
				.andExpect(status().isAccepted())
				.andExpect(jsonPath("$.accessToken").doesNotExist());

		AuthOtpTestSupport.verifyRegistration(mockMvc, outboxRepository, cryptoService, "refresh.reg@circleup.test");

		MvcResult loginResult = mockMvc.perform(post("/api/auth/login")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"refresh.reg@circleup.test","password":"StrongPassword123"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.accessToken").isNotEmpty())
				.andReturn();

		String loginCookie = loginResult.getResponse().getHeader(HttpHeaders.SET_COOKIE);
		assertThat(loginCookie)
				.isNotBlank()
				.contains(REFRESH_COOKIE_NAME + "=")
				.contains("HttpOnly");
	}

	@Test
	void refreshRotatesTokenAndReuseRevokesEntireFamily() throws Exception {
		Cookie firstCookie = extractCookie(registerAndLogin("refresh.rotate@circleup.test", "StrongPassword123"));
		assertThat(firstCookie).isNotNull();

		MvcResult refreshResult = mockMvc.perform(post("/api/auth/refresh")
						.header(HttpHeaders.ORIGIN, ALLOWED_ORIGIN)
						.cookie(firstCookie))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.accessToken").isNotEmpty())
				.andExpect(jsonPath("$.user.email").value("refresh.rotate@circleup.test"))
				.andExpect(jsonPath("$.user.roles[0]").value("ROLE_USER"))
				.andReturn();

		Cookie rotatedCookie = extractCookie(refreshResult);
		assertThat(rotatedCookie).isNotNull();
		assertThat(rotatedCookie.getValue()).isNotEqualTo(firstCookie.getValue());

		// Reusing the old rotated token must fail and revoke the entire session family.
		MvcResult reuseResult = mockMvc.perform(post("/api/auth/refresh")
						.header(HttpHeaders.ORIGIN, ALLOWED_ORIGIN)
						.cookie(firstCookie))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("INVALID_REFRESH_TOKEN"))
				.andReturn();
		assertThat(reuseResult.getResponse().getHeader(HttpHeaders.SET_COOKIE)).contains("Max-Age=0");

		// Even the newest token in that compromised family must now be rejected.
		mockMvc.perform(post("/api/auth/refresh")
						.header(HttpHeaders.ORIGIN, ALLOWED_ORIGIN)
						.cookie(rotatedCookie))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("INVALID_REFRESH_TOKEN"));
	}

	@Test
	void logoutRevokesFamilyAndClearsCookie() throws Exception {
		Cookie cookie = extractCookie(registerAndLogin("refresh.logout@circleup.test", "StrongPassword123"));
		assertThat(cookie).isNotNull();

		MvcResult logoutResult = mockMvc.perform(post("/api/auth/logout")
						.header(HttpHeaders.ORIGIN, ALLOWED_ORIGIN)
						.cookie(cookie))
				.andExpect(status().isNoContent())
				.andReturn();

		assertThat(logoutResult.getResponse().getHeader(HttpHeaders.SET_COOKIE)).contains("Max-Age=0");

		mockMvc.perform(post("/api/auth/refresh")
						.header(HttpHeaders.ORIGIN, ALLOWED_ORIGIN)
						.cookie(cookie))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("INVALID_REFRESH_TOKEN"));
	}

	@Test
	void refreshRejectsDisabledUserAndClearsCookie() throws Exception {
		Cookie cookie = extractCookie(registerAndLogin("refresh.disabled@circleup.test", "StrongPassword123"));
		AuthUser user = authUserRepository.findByEmailIgnoreCase("refresh.disabled@circleup.test").orElseThrow();
		user.setEnabled(false);
		authUserRepository.saveAndFlush(user);

		MvcResult result = mockMvc.perform(post("/api/auth/refresh")
						.header(HttpHeaders.ORIGIN, ALLOWED_ORIGIN)
						.cookie(cookie))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("ACCOUNT_DISABLED"))
				.andReturn();

		assertThat(result.getResponse().getHeader(HttpHeaders.SET_COOKIE)).contains("Max-Age=0");
	}

	@Test
	void refreshAndLogoutRejectDisallowedOrigin() throws Exception {
		mockMvc.perform(post("/api/auth/refresh")
						.header(HttpHeaders.ORIGIN, "https://evil.example"))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("FORBIDDEN_ORIGIN"));

		mockMvc.perform(post("/api/auth/logout")
						.header(HttpHeaders.ORIGIN, "https://evil.example"))
				.andExpect(status().isForbidden())
				.andExpect(jsonPath("$.code").value("FORBIDDEN_ORIGIN"));
	}

	@Test
	void refreshWithoutCookieReturnsUnauthorizedAndClearsCookie() throws Exception {
		MvcResult result = mockMvc.perform(post("/api/auth/refresh")
						.header(HttpHeaders.ORIGIN, ALLOWED_ORIGIN))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("INVALID_REFRESH_TOKEN"))
				.andReturn();

		assertThat(result.getResponse().getHeader(HttpHeaders.SET_COOKIE)).contains("Max-Age=0");
	}

	private static Cookie extractCookie(MvcResult result) {
		List<String> setCookies = result.getResponse().getHeaders(HttpHeaders.SET_COOKIE);
		for (String header : setCookies) {
			if (header.startsWith(REFRESH_COOKIE_NAME + "=")) {
				String valuePart = header.substring((REFRESH_COOKIE_NAME + "=").length());
				int semi = valuePart.indexOf(';');
				String rawValue = semi >= 0 ? valuePart.substring(0, semi) : valuePart;
				return new Cookie(REFRESH_COOKIE_NAME, rawValue);
			}
		}
		return null;
	}

	private MvcResult registerAndLogin(String email, String password) throws Exception {
		mockMvc.perform(post("/api/auth/register")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","password":"%s"}
								""".formatted(email, password)))
				.andExpect(status().isAccepted());
		AuthOtpTestSupport.verifyRegistration(mockMvc, outboxRepository, cryptoService, email);
		return mockMvc.perform(post("/api/auth/login")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"email":"%s","password":"%s"}
								""".formatted(email, password)))
				.andExpect(status().isOk())
				.andReturn();
	}
}
