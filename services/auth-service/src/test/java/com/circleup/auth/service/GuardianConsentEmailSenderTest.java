package com.circleup.auth.service;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class GuardianConsentEmailSenderTest {

	@Test
	void derivesDockerLanAndLocalUrlsFromVerificationBaseUrl() {
		GuardianConsentEmailSender dockerSender = new GuardianConsentEmailSender(
				(SmtpEmailClient) null, "", "http://10.1.11.244:5173/verify-email", false
		);
		assertThat(dockerSender.getResolvedConfirmBaseUrl())
				.isEqualTo("http://10.1.11.244:5173/guardian-consent/confirm");

		GuardianConsentEmailSender localSender = new GuardianConsentEmailSender(
				(SmtpEmailClient) null, "", "http://localhost:5173/verify-email", false
		);
		assertThat(localSender.getResolvedConfirmBaseUrl())
				.isEqualTo("http://localhost:5173/guardian-consent/confirm");
	}

	@Test
	void supportsStagingAndProductionHttpsAndRejectsHttpWhenHttpsRequired() {
		GuardianConsentEmailSender stagingSender = new GuardianConsentEmailSender(
				(SmtpEmailClient) null, "", "https://staging.circleup.app/verify-email", true
		);
		assertThat(stagingSender.getResolvedConfirmBaseUrl())
				.isEqualTo("https://staging.circleup.app/guardian-consent/confirm");

		GuardianConsentEmailSender prodExplicit = new GuardianConsentEmailSender(
				(SmtpEmailClient) null, "https://app.circleup.app/guardian-consent/confirm", "https://ignored.example/verify-email", true
		);
		assertThat(prodExplicit.getResolvedConfirmBaseUrl())
				.isEqualTo("https://app.circleup.app/guardian-consent/confirm");

		GuardianConsentEmailSender httpBlockedInProd = new GuardianConsentEmailSender(
				(SmtpEmailClient) null, "http://app.circleup.app/guardian-consent/confirm", "", true
		);
		assertThat(httpBlockedInProd.getResolvedConfirmBaseUrl()).isNull();
	}

	@Test
	void failsSafelyWhenUrlMissingOrUnsafeAndNeverHardcodesLocalhost() {
		SmtpEmailClient smtp = mock(SmtpEmailClient.class);

		GuardianConsentEmailSender missing = new GuardianConsentEmailSender(smtp, "", "", false);
		assertThat(missing.getResolvedConfirmBaseUrl()).isNull();
		assertThat(missing.sendConfirmationEmail("g@example.com", "tok", "PARENT", "v1.0-dpdp", Instant.now().plusSeconds(60))).isFalse();

		GuardianConsentEmailSender unsafeScheme = new GuardianConsentEmailSender(smtp, "javascript:alert(1)", "", false);
		assertThat(unsafeScheme.getResolvedConfirmBaseUrl()).isNull();

		GuardianConsentEmailSender userInfo = new GuardianConsentEmailSender(smtp, "https://evil@app.circleup.app/guardian-consent/confirm", "", true);
		assertThat(userInfo.getResolvedConfirmBaseUrl()).isNull();

		verify(smtp, never()).sendPlainText(anyString(), anyString(), anyString(), anyString());
	}

	@Test
	void dispatchesDerivedHttpsConfirmLinkWithUrlEncodedToken() {
		SmtpEmailClient smtp = mock(SmtpEmailClient.class);
		GuardianConsentEmailSender sender = new GuardianConsentEmailSender(
				smtp, "", "https://app.circleup.app/verify-email", true
		);

		boolean sent = sender.sendConfirmationEmail(
				"guardian@example.com", "tok+1/2", "PARENT", "v1.0-dpdp", Instant.parse("2026-12-28T12:00:00Z")
		);
		assertThat(sent).isTrue();

		ArgumentCaptor<String> body = ArgumentCaptor.forClass(String.class);
		verify(smtp).sendPlainText(eq("guardian@example.com"), anyString(), body.capture(), eq("guardian_consent_confirm"));
		assertThat(body.getValue()).contains("https://app.circleup.app/guardian-consent/confirm?token=tok%2B1%2F2");
		assertThat(body.getValue()).contains("does NOT by itself activate");
	}
}
