package com.circleup.auth.model;

/**
 * Backend-derived account age classification based on {@code date_of_birth}.
 * Users cannot choose or override their account type.
 */
public enum AccountType {
	MINOR,
	MAJOR
}
