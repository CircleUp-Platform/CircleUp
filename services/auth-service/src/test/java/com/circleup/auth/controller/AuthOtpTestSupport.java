package com.circleup.auth.controller;

import com.circleup.auth.model.EmailOutboxMessage;
import com.circleup.auth.model.EmailOutboxType;
import com.circleup.auth.repository.EmailOutboxRepository;
import com.circleup.auth.service.EmailOutboxCryptoService;
import org.springframework.test.web.servlet.MockMvc;

import java.util.Comparator;
import java.util.Locale;

import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

public final class AuthOtpTestSupport {

	private AuthOtpTestSupport() {
	}

	public static String latestOtp(
			EmailOutboxRepository outboxRepository,
			EmailOutboxCryptoService cryptoService,
			String email
	) {
		EmailOutboxMessage message = outboxRepository.findAll().stream()
				.filter(item -> item.getEmailType() == EmailOutboxType.EMAIL_VERIFICATION_OTP)
				.filter(item -> item.getRecipientEmail().toLowerCase(Locale.ROOT).equals(email.toLowerCase(Locale.ROOT)))
				.max(Comparator.comparing(EmailOutboxMessage::getCreatedAt))
				.orElseThrow(() -> new AssertionError("No OTP email was queued for the registered account."));
		return cryptoService.decrypt(message.getEncryptedPayload());
	}

	public static void verifyRegistration(
			MockMvc mockMvc,
			EmailOutboxRepository outboxRepository,
			EmailOutboxCryptoService cryptoService,
			String email
	) throws Exception {
		String otp = latestOtp(outboxRepository, cryptoService, email);
		mockMvc.perform(post("/api/auth/otp/verify")
						.contentType(APPLICATION_JSON)
						.content("""
								{"email":"%s","otp":"%s"}
								""".formatted(email, otp)))
				.andExpect(status().isOk());
	}
}
