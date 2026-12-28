package com.circleup.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/**
 * Request payload for registering a new CircleUp user account.
 * Date of birth and guardian fields are never logged or exposed in public responses.
 */
public record RegisterRequest(
		@NotBlank(message = "Email must not be blank")
		@Email(message = "Email must be a valid email address")
		@Size(max = 255, message = "Email must not exceed 255 characters")
		String email,

		@NotBlank(message = "Password must not be blank")
		@Size(min = 8, max = 72, message = "Password must be between 8 and 72 characters")
		@MaxUtf8Bytes(value = 72, message = "Password must not exceed 72 UTF-8 bytes")
		String password,

		@Size(max = 120, message = "Full name must not exceed 120 characters")
		String fullName,

		LocalDate dateOfBirth,

		@Email(message = "Guardian email must be a valid email address")
		@Size(max = 255, message = "Guardian email must not exceed 255 characters")
		String guardianEmail,

		@Size(max = 32, message = "Guardian relationship must not exceed 32 characters")
		String guardianRelationship
) {
	public RegisterRequest(String email, String password) {
		this(email, password, null, null, null, null);
	}

	public RegisterRequest(String email, String password, String fullName) {
		this(email, password, fullName, null, null, null);
	}

	public RegisterRequest(String email, String password, String fullName, LocalDate dateOfBirth) {
		this(email, password, fullName, dateOfBirth, null, null);
	}
}
