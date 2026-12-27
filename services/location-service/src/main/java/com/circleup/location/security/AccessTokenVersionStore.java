package com.circleup.location.security;

import java.util.UUID;

/**
 * Validates per-user access token versions against Auth Service's authoritative revocation store.
 */
public interface AccessTokenVersionStore {

	ValidationStatus validateTokenVersion(UUID userId, long tokenVersion);

	enum ValidationStatus {
		VALID,
		REVOKED,
		UNAVAILABLE
	}
}
