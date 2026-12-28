package com.circleup.auth.model;

/**
 * Lifecycle status of a guardian consent record for a minor (under-18) account.
 */
public enum GuardianConsentStatus {
	PENDING,
	VERIFIED,
	REJECTED,
	REVOKED,
	EXPIRED
}
