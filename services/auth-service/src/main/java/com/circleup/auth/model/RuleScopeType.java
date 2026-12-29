package com.circleup.auth.model;

/**
 * Rule scope precedence: ORGANIZATION > REGION > GLOBAL.
 */
public enum RuleScopeType {
	GLOBAL,
	REGION,
	ORGANIZATION
}
