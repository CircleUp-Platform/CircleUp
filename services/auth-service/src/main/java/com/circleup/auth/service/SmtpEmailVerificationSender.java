package com.circleup.auth.service;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.time.Instant;

/**
 * SMTP implementation for email verification delivery when {@code circleup.mail.enabled=true}.
 * Never logs raw verification tokens or recipient addresses.
 */
@Component
@ConditionalOnProperty(prefix = "circleup.mail", name = "enabled", havingValue = "true")
public class SmtpEmailVerificationSender implements EmailVerificationSender {

	private final SmtpEmailClient smtpEmailClient;

	public SmtpEmailVerificationSender(SmtpEmailClient smtpEmailClient) {
		this.smtpEmailClient = smtpEmailClient;
	}

	@Override
	public void sendVerificationEmail(String recipientEmail, String verificationUrl, Instant expiresAt) {
		String subject = "Verify your CircleUp email address";
		String body = "Please verify your CircleUp email address using the link below:\n\n"
				+ verificationUrl
				+ "\n\nThis link expires at " + expiresAt + " UTC.\n"
				+ "If you did not create a CircleUp account, you can ignore this email.";
		smtpEmailClient.sendPlainText(recipientEmail, subject, body, "email_verification");
	}

	@Override
	public void sendVerificationOtpEmail(String recipientEmail, String otpCode, Instant expiresAt) {
		String subject = "Your CircleUp verification code";
		String body = "Use the 6-digit code below to verify your CircleUp account:\n\n"
				+ otpCode
				+ "\n\nThis code expires at " + expiresAt + " UTC and can only be used once.\n"
				+ "If you did not create a CircleUp account, you can ignore this email.";
		smtpEmailClient.sendPlainText(recipientEmail, subject, body, "email_verification_otp");
	}
}
