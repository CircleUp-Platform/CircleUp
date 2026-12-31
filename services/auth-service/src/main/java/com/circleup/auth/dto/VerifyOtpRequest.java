package com.circleup.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Request payload for verifying an email OTP after registration.
 */
public record VerifyOtpRequest(
		@NotBlank(message = "Email must not be blank")
		@Email(message = "Email must be a valid email address")
		@Size(max = 255, message = "Email must not exceed 255 characters")
		String email,

		@NotBlank(message = "OTP must not be blank")
		@Pattern(regexp = "^[0-9]{6}$", message = "OTP must be a 6-digit code")
		String otp
) {
}
