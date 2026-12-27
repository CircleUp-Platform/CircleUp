package com.circleup.location.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.util.List;
import java.util.UUID;

import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ActiveProfiles("test")
class WebSocketConfigSecurityTest {

	@Autowired
	private WebApplicationContext context;

	@Test
	void resolveAllowedOriginsTrimsAndAcceptsExplicitOrigins() {
		String[] resolved = WebSocketConfig.resolveAllowedOrigins(
				List.of("  http://localhost:5173 ", "https://app.circleup.example")
		);
		assertArrayEquals(new String[]{"http://localhost:5173", "https://app.circleup.example"}, resolved);
	}

	@Test
	void resolveAllowedOriginsRejectsWildcardAndEmptyValues() {
		assertThrows(IllegalStateException.class, () -> WebSocketConfig.resolveAllowedOrigins(List.of("*")));
		assertThrows(IllegalStateException.class, () -> WebSocketConfig.resolveAllowedOrigins(List.of("http://localhost:5173", "*")));
		assertThrows(IllegalStateException.class, () -> WebSocketConfig.resolveAllowedOrigins(List.of()));
		assertThrows(IllegalStateException.class, () -> WebSocketConfig.resolveAllowedOrigins(List.of("   ")));
	}

	@Test
	void websocketHandshakeEndpointIsNotBlockedByHttpJwtAuth() throws Exception {
		MockMvc mockMvc = MockMvcBuilders.webAppContextSetup(context)
				.apply(springSecurity())
				.build();

		mockMvc.perform(get(WebSocketConfig.WS_ENDPOINT)
						.header("Origin", "http://localhost:5173"))
				.andExpect(status().is(not(401)))
				.andExpect(status().is(not(403)));
	}

	@Test
	void protectedLocationRestEndpointStillRequiresJwt() throws Exception {
		MockMvc mockMvc = MockMvcBuilders.webAppContextSetup(context)
				.apply(springSecurity())
				.build();

		mockMvc.perform(get("/api/location/groups/{groupId}/live", UUID.randomUUID()))
				.andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
	}
}
