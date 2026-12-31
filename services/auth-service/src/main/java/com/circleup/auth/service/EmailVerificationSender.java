package com.circleup.auth.service;

import java.time.Instant;

/**
 * Pluggable abstraction for delivering email verification links.
 */
public interface EmailVerificationSender {

	void sendVerificationEmail(String recipientEmail, String verificationUrl, Instant expiresAt);

	default void sendVerificationOtpEmail(String recipientEmail, String otpCode, Instant expiresAt) {
		throw new UnsupportedOperationException("OTP email sending is not configured for this sender.");
	}
}
