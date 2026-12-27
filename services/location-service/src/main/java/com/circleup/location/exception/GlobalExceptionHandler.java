package com.circleup.location.exception;

import com.circleup.location.client.GroupMembershipUnavailableException;
import com.circleup.location.security.ApiErrorResponse;
import com.circleup.location.storage.LocationStoreUnavailableException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import java.time.Instant;
import java.util.Collections;
import java.util.List;

@RestControllerAdvice
public class GlobalExceptionHandler {

	private static final String HEADER_REQUEST_ID = "X-Request-Id";

	@ExceptionHandler(LocationAccessDeniedException.class)
	public ResponseEntity<ApiErrorResponse> handleAccessDenied(
			LocationAccessDeniedException ex,
			HttpServletRequest request
	) {
		return buildResponse(HttpStatus.FORBIDDEN, "FORBIDDEN", ex.getMessage(), request, Collections.emptyList());
	}

	@ExceptionHandler(LocationSessionNotFoundException.class)
	public ResponseEntity<ApiErrorResponse> handleNotFound(
			LocationSessionNotFoundException ex,
			HttpServletRequest request
	) {
		return buildResponse(HttpStatus.NOT_FOUND, "LOCATION_SESSION_NOT_FOUND", ex.getMessage(), request, Collections.emptyList());
	}

	@ExceptionHandler(LocationValidationException.class)
	public ResponseEntity<ApiErrorResponse> handleValidation(
			LocationValidationException ex,
			HttpServletRequest request
	) {
		return buildResponse(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", ex.getMessage(), request, Collections.emptyList());
	}

	@ExceptionHandler(LocationRateLimitException.class)
	public ResponseEntity<ApiErrorResponse> handleRateLimit(
			LocationRateLimitException ex,
			HttpServletRequest request
	) {
		return buildResponse(HttpStatus.TOO_MANY_REQUESTS, "LOCATION_UPDATE_RATE_LIMITED", ex.getMessage(), request, Collections.emptyList());
	}

	@ExceptionHandler(GroupMembershipUnavailableException.class)
	public ResponseEntity<ApiErrorResponse> handleGroupUnavailable(
			GroupMembershipUnavailableException ex,
			HttpServletRequest request
	) {
		return buildResponse(HttpStatus.SERVICE_UNAVAILABLE, "GROUP_MEMBERSHIP_UNAVAILABLE", ex.getMessage(), request, Collections.emptyList());
	}

	@ExceptionHandler(LocationStoreUnavailableException.class)
	public ResponseEntity<ApiErrorResponse> handleStoreUnavailable(
			LocationStoreUnavailableException ex,
			HttpServletRequest request
	) {
		return buildResponse(HttpStatus.SERVICE_UNAVAILABLE, "LOCATION_STORE_UNAVAILABLE", ex.getMessage(), request, Collections.emptyList());
	}

	@ExceptionHandler(MethodArgumentNotValidException.class)
	public ResponseEntity<ApiErrorResponse> handleMethodArgumentNotValid(
			MethodArgumentNotValidException ex,
			HttpServletRequest request
	) {
		List<ApiErrorResponse.ApiErrorDetail> details = ex.getBindingResult().getFieldErrors().stream()
				.map(err -> new ApiErrorResponse.ApiErrorDetail(err.getField(), err.getDefaultMessage()))
				.toList();
		return buildResponse(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Request validation failed.", request, details);
	}

	@ExceptionHandler({MethodArgumentTypeMismatchException.class, HttpMessageNotReadableException.class})
	public ResponseEntity<ApiErrorResponse> handleBadRequest(
			Exception ex,
			HttpServletRequest request
	) {
		return buildResponse(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Malformed request parameter or body.", request, Collections.emptyList());
	}

	private ResponseEntity<ApiErrorResponse> buildResponse(
			HttpStatus status,
			String code,
			String message,
			HttpServletRequest request,
			List<ApiErrorResponse.ApiErrorDetail> details
	) {
		String correlationId = request.getHeader(HEADER_REQUEST_ID);
		if (correlationId != null && correlationId.isBlank()) {
			correlationId = null;
		}
		ApiErrorResponse body = new ApiErrorResponse(
				Instant.now(),
				status.value(),
				status.getReasonPhrase(),
				code,
				message,
				request.getRequestURI(),
				details,
				correlationId
		);
		return ResponseEntity.status(status).body(body);
	}
}
