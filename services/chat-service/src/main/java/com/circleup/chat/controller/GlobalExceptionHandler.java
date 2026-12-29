package com.circleup.chat.controller;

import com.circleup.chat.client.FriendshipVerificationUnavailableException;
import com.circleup.chat.client.HttpGroupMembershipClient;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

@RestControllerAdvice
public class GlobalExceptionHandler {

	private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

	@ExceptionHandler(IllegalArgumentException.class)
	public ResponseEntity<Map<String, Object>> handleBadRequest(IllegalArgumentException ex, HttpServletRequest req) {
		return build(HttpStatus.BAD_REQUEST, "BAD_REQUEST", ex.getMessage(), req.getRequestURI());
	}

	@ExceptionHandler(MethodArgumentNotValidException.class)
	public ResponseEntity<Map<String, Object>> handleValidation(MethodArgumentNotValidException ex, HttpServletRequest req) {
		String msg = ex.getBindingResult().getFieldErrors().stream()
				.map(e -> e.getField() + ": " + e.getDefaultMessage())
				.findFirst().orElse("Validation failed.");
		return build(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", msg, req.getRequestURI());
	}

	@ExceptionHandler(InsufficientAuthenticationException.class)
	public ResponseEntity<Map<String, Object>> handleUnauthorized(InsufficientAuthenticationException ex, HttpServletRequest req) {
		return build(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", ex.getMessage(), req.getRequestURI());
	}

	@ExceptionHandler(AccessDeniedException.class)
	public ResponseEntity<Map<String, Object>> handleForbidden(AccessDeniedException ex, HttpServletRequest req) {
		return build(HttpStatus.FORBIDDEN, "FORBIDDEN", ex.getMessage(), req.getRequestURI());
	}

	@ExceptionHandler(NoSuchElementException.class)
	public ResponseEntity<Map<String, Object>> handleNotFound(NoSuchElementException ex, HttpServletRequest req) {
		return build(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", ex.getMessage(), req.getRequestURI());
	}

	@ExceptionHandler(HttpGroupMembershipClient.ServiceUnavailableException.class)
	public ResponseEntity<Map<String, Object>> handleUnavailable(
			HttpGroupMembershipClient.ServiceUnavailableException ex, HttpServletRequest req
	) {
		return build(HttpStatus.SERVICE_UNAVAILABLE, "SERVICE_UNAVAILABLE", ex.getMessage(), req.getRequestURI());
	}

	@ExceptionHandler(FriendshipVerificationUnavailableException.class)
	public ResponseEntity<Map<String, Object>> handleFriendshipUnavailable(
			FriendshipVerificationUnavailableException ex, HttpServletRequest req
	) {
		return build(HttpStatus.SERVICE_UNAVAILABLE, "USER_SERVICE_UNAVAILABLE", ex.getMessage(), req.getRequestURI());
	}

	@ExceptionHandler(DataAccessException.class)
	public ResponseEntity<Map<String, Object>> handleDataAccess(DataAccessException ex, HttpServletRequest req) {
		log.error("Database operation failed ({})", ex.getClass().getSimpleName());
		return build(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR",
				"A database error occurred.", req.getRequestURI());
	}

	@ExceptionHandler(Exception.class)
	public ResponseEntity<Map<String, Object>> handleUnexpected(Exception ex, HttpServletRequest req) {
		log.error("Unhandled server exception ({})", ex.getClass().getSimpleName());
		return build(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR",
				"An unexpected error occurred.", req.getRequestURI());
	}

	private ResponseEntity<Map<String, Object>> build(HttpStatus status, String code, String message, String path) {
		return ResponseEntity.status(status).body(Map.of(
				"timestamp", Instant.now().toString(),
				"status", status.value(),
				"error", status.getReasonPhrase(),
				"code", code,
				"message", message != null ? message : status.getReasonPhrase(),
				"path", path,
				"details", List.of()
		));
	}
}
