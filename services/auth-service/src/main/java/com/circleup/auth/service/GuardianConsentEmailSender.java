package com.circleup.auth.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Locale;

/**
 * Sends guardian email-confirmation requests using the existing {@link SmtpEmailClient}
 * when SMTP is configured. Never hardcodes localhost as a universal fallback and never
 * logs raw tokens, URLs, or recipient email addresses.
 *
 * URL resolution order:
 * 1. Explicit {@code circleup.guardian-consent.confirm-base-url} (if configured)
 * 2. Derived {@code <scheme>://<authority>/guardian-consent/confirm} from
 *    {@code circleup.email-verification.verification-base-url} (existing single frontend origin source)
 */
@Component
public class GuardianConsentEmailSender {

	public static final String CONFIRM_ROUTE = "/guardian-consent/confirm";
	private static final Logger log = LoggerFactory.getLogger(GuardianConsentEmailSender.class);

	private final SmtpEmailClient smtpEmailClient;
	private final String resolvedConfirmBaseUrl;
	private final boolean requireHttps;

	@Autowired
	public GuardianConsentEmailSender(
			ObjectProvider<SmtpEmailClient> smtpEmailClientProvider,
			@Value("${circleup.guardian-consent.confirm-base-url:}") String explicitConfirmBaseUrl,
			@Value("${circleup.email-verification.verification-base-url:}") String verificationBaseUrl,
			@Value("${circleup.guardian-consent.require-https:false}") boolean requireHttps
	) {
		this(
				smtpEmailClientProvider != null ? smtpEmailClientProvider.getIfAvailable() : null,
				explicitConfirmBaseUrl,
				verificationBaseUrl,
				requireHttps
		);
	}

	GuardianConsentEmailSender(
			SmtpEmailClient smtpEmailClient,
			String explicitConfirmBaseUrl,
			String verificationBaseUrl,
			boolean requireHttps
	) {
		this.smtpEmailClient = smtpEmailClient;
		this.requireHttps = requireHttps;
		this.resolvedConfirmBaseUrl = resolveAndValidateConfirmBaseUrl(
				explicitConfirmBaseUrl,
				verificationBaseUrl,
				requireHttps
		);
	}

	public boolean isAvailable() {
		return smtpEmailClient != null && resolvedConfirmBaseUrl != null;
	}

	String getResolvedConfirmBaseUrl() {
		return resolvedConfirmBaseUrl;
	}

	/**
	 * Sends a single-use expiring confirmation link to the guardian email.
	 * Returns true only if SMTP accepted the message; fails safely without throwing.
	 */
	public boolean sendConfirmationEmail(
			String guardianEmail,
			String rawToken,
			String relationship,
			String policyVersion,
			Instant expiresAt
	) {
		if (smtpEmailClient == null) {
			log.info("Guardian consent SMTP client unavailable; confirmation remains pending without email delivery.");
			return false;
		}
		if (resolvedConfirmBaseUrl == null) {
			log.warn("Guardian consent confirmation URL is missing or invalid (requireHttps={}); email not sent.", requireHttps);
			return false;
		}
		String confirmUrl = buildConfirmUrl(rawToken);

		try {
			sendConfirmationUrlOrThrow(guardianEmail, confirmUrl, relationship, policyVersion, expiresAt);
			return true;
		} catch (RuntimeException ex) {
			log.warn("Guardian consent confirmation email delivery failed ({})", ex.getClass().getSimpleName());
			return false;
		}
	}

	/**
	 * Dispatches a pre-built guardian confirmation URL over SMTP and propagates failures
	 * so {@link EmailOutboxWorker} can schedule bounded exponential backoff retries.
	 * Never logs raw tokens, URLs, or recipient email addresses.
	 */
	void sendConfirmationUrlOrThrow(
			String guardianEmail,
			String confirmUrl,
			String relationship,
			String policyVersion,
			Instant expiresAt
	) {
		if (smtpEmailClient == null) {
			throw new IllegalStateException("Guardian consent SMTP client is unavailable.");
		}
		String subject = "CircleUp: Guardian consent email confirmation required";
		String body = "Hello,\n\n"
				+ "A minor account registration on CircleUp listed this email address as a " + relationship + ".\n\n"
				+ "Policy version: " + policyVersion + "\n"
				+ "Link expires at (UTC): " + expiresAt + "\n\n"
				+ "Please review and confirm or decline this request using the link below:\n"
				+ confirmUrl + "\n\n"
				+ "Important notice:\n"
				+ "- Confirming this email proves access to this inbox only.\n"
				+ "- It does NOT by itself activate the minor account or constitute legal guardianship verification.\n"
				+ "- If you did not expect this request, you may decline it or ignore this email.\n\n"
				+ "— CircleUp Trust & Safety";
		smtpEmailClient.sendPlainText(guardianEmail, subject, body, "guardian_consent_confirm");
		log.info("Guardian consent confirmation email dispatched (policy={})", policyVersion);
	}

	String buildConfirmUrl(String rawToken) {
		String encodedToken = URLEncoder.encode(rawToken, StandardCharsets.UTF_8);
		String separator = resolvedConfirmBaseUrl.contains("?") ? "&" : "?";
		return resolvedConfirmBaseUrl + separator + "token=" + encodedToken;
	}

	static String resolveAndValidateConfirmBaseUrl(
			String explicitConfirmBaseUrl,
			String verificationBaseUrl,
			boolean requireHttps
	) {
		String candidate = null;
		if (explicitConfirmBaseUrl != null && !explicitConfirmBaseUrl.isBlank()) {
			candidate = explicitConfirmBaseUrl.trim();
		} else if (verificationBaseUrl != null && !verificationBaseUrl.isBlank()) {
			URI originUri = parseSafeUri(verificationBaseUrl.trim(), requireHttps);
			if (originUri != null) {
				String authority = originUri.getRawAuthority();
				candidate = originUri.getScheme().toLowerCase(Locale.ROOT) + "://" + authority + CONFIRM_ROUTE;
			}
		}
		if (candidate == null) {
			return null;
		}
		URI validated = parseSafeUri(candidate, requireHttps);
		if (validated == null) {
			return null;
		}
		return candidate.endsWith("/") ? candidate.substring(0, candidate.length() - 1) : candidate;
	}

	private static URI parseSafeUri(String rawUrl, boolean requireHttps) {
		try {
			URI uri = URI.create(rawUrl);
			String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
			if (!"http".equals(scheme) && !"https".equals(scheme)) {
				return null;
			}
			if (requireHttps && !"https".equals(scheme)) {
				return null;
			}
			if (uri.getHost() == null || uri.getHost().isBlank()) {
				return null;
			}
			if (uri.getRawUserInfo() != null || uri.getRawFragment() != null) {
				return null;
			}
			return uri;
		} catch (IllegalArgumentException ex) {
			return null;
		}
	}
}
