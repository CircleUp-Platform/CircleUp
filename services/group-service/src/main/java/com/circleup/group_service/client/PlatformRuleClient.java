package com.circleup.group_service.client;

import java.util.Optional;
import java.util.OptionalLong;

/**
 * Resolves dynamic platform rules and minimal age/consent eligibility owned by Auth Service.
 * When enabled, implementations must fail closed if Auth Service is unreachable.
 */
public interface PlatformRuleClient {

    record UserEligibility(
            String userId,
            boolean hasDob,
            Integer ageYears,
            boolean isMinor,
            String guardianConsentStatus
    ) {
    }

    OptionalLong getOptionalLongRule(String ruleKey, String region, String organizationId);

    default Optional<UserEligibility> getUserEligibility(String userId) {
        return Optional.empty();
    }

    boolean isEnabled();
}
