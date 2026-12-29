package com.circleup.auth.dto;

import java.util.List;
import java.util.UUID;

/**
 * Authentication response containing an access token and non-sensitive user summary.
 */
public record AuthResponse(
		String accessToken,
		String tokenType,
		long expiresInSeconds,
		UserSummary user,
		String guardianConsentStatus,
		String message
) {

	public AuthResponse(String accessToken, String tokenType, long expiresInSeconds, UserSummary user) {
		this(accessToken, tokenType, expiresInSeconds, user, null, null);
	}

	public static AuthResponse bearer(String accessToken, long expiresInSeconds, UserSummary user) {
		return new AuthResponse(accessToken, "Bearer", expiresInSeconds, user, null, null);
	}

	public static AuthResponse pendingGuardianConsent(UserSummary user, String message) {
		return new AuthResponse(null, null, 0L, user, "PENDING", message);
	}

	/**
	 * Public identity summary returned after authentication; never includes password data or DOB.
	 */
	public record UserSummary(
			UUID id,
			String email,
			List<String> roles
	) {
		public UserSummary {
			roles = roles == null ? List.of() : List.copyOf(roles);
		}
	}
}
