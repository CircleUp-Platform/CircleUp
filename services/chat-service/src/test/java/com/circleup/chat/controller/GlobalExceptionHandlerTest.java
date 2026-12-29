package com.circleup.chat.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.dao.InvalidDataAccessResourceUsageException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.InsufficientAuthenticationException;

import com.circleup.chat.client.FriendshipVerificationUnavailableException;

class GlobalExceptionHandlerTest {

	private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

	private MockHttpServletRequest req() {
		return new MockHttpServletRequest("POST", "/api/chat/conversations/direct");
	}

	@Test
	void unexpectedDatabaseExceptionReturnsSafe500WithoutLeakingSql() {
		InvalidDataAccessResourceUsageException ex =
				new InvalidDataAccessResourceUsageException("ERROR: permission denied for schema chat_service");
		ResponseEntity<Map<String, Object>> res = handler.handleDataAccess(ex, req());

		assertEquals(HttpStatus.INTERNAL_SERVER_ERROR, res.getStatusCode());
		assertEquals("INTERNAL_ERROR", res.getBody().get("code"));
		String msg = String.valueOf(res.getBody().get("message"));
		assertFalse(msg.contains("permission denied"));
		assertFalse(msg.contains("chat_service"));
	}

	@Test
	void unexpectedExceptionReturnsSafe500() {
		ResponseEntity<Map<String, Object>> res =
				handler.handleUnexpected(new RuntimeException("secret internal detail"), req());

		assertEquals(HttpStatus.INTERNAL_SERVER_ERROR, res.getStatusCode());
		assertEquals("INTERNAL_ERROR", res.getBody().get("code"));
		assertFalse(String.valueOf(res.getBody().get("message")).contains("secret"));
	}

	@Test
	void friendshipUnavailableReturns503AndSecurityErrorsPreserveStatus() {
		ResponseEntity<Map<String, Object>> unavailable = handler.handleFriendshipUnavailable(
				new FriendshipVerificationUnavailableException("Unable to verify friendship status at this time."), req());
		assertEquals(HttpStatus.SERVICE_UNAVAILABLE, unavailable.getStatusCode());
		assertEquals("USER_SERVICE_UNAVAILABLE", unavailable.getBody().get("code"));

		ResponseEntity<Map<String, Object>> forbidden =
				handler.handleForbidden(new AccessDeniedException("Denied"), req());
		assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());

		ResponseEntity<Map<String, Object>> unauth =
				handler.handleUnauthorized(new InsufficientAuthenticationException("Missing auth"), req());
		assertEquals(HttpStatus.UNAUTHORIZED, unauth.getStatusCode());
	}
}
