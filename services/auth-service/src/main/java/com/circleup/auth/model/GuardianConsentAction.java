package com.circleup.auth.model;

/**
 * Immutable audit actions recorded for guardian consent state transitions.
 */
public enum GuardianConsentAction {
	REQUESTED,
	VERIFIED,
	REJECTED,
	REVOKED,
	EXPIRED
}
