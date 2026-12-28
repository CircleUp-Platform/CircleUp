package com.circleup.chat.security;

import java.util.UUID;

public interface AccessTokenVersionStore {

	ValidationStatus validateTokenVersion(UUID userId, long tokenVersion);

	enum ValidationStatus {
		VALID,
		REVOKED,
		UNAVAILABLE
	}
}
