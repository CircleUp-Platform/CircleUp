package com.circleup.auth.service;

import java.util.UUID;

/**
 * Abstraction for legally reliable external guardian identity/relationship verification
 * (e.g., DigiLocker or government-backed parental consent API).
 *
 * Email confirmation proves inbox access only and must NOT be treated as legal verification.
 */
public interface GuardianIdentityVerificationProvider {

	String providerName();

	boolean isConfigured();

	default String initiateVerification(UUID consentId, UUID minorUserId) {
		return "PENDING_PROVIDER";
	}
}
