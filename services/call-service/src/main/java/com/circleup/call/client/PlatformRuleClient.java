package com.circleup.call.client;

import java.util.Optional;
import java.util.OptionalLong;

/**
 * Resolves dynamic platform rules owned by Auth Service.
 * When enabled, implementations must fail closed if Auth Service is unreachable.
 */
public interface PlatformRuleClient {

	OptionalLong getOptionalLongRule(String ruleKey, String region, String organizationId);

	Optional<Boolean> getOptionalBooleanRule(String ruleKey, String region, String organizationId);

	boolean isEnabled();
}
