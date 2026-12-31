package com.circleup.group_service.service;

import com.circleup.group_service.client.PlatformRuleClient.UserEligibility;
import com.circleup.group_service.entity.AccountType;
import com.circleup.group_service.entity.GroupType;

/**
 * Centralized rules for Major/Minor group creation, membership eligibility, and the
 * hard 8-member group capacity (including all admins).
 */
public final class GroupEligibilityPolicy {

    public static final int MAX_GROUP_MEMBERS = 8;

    private GroupEligibilityPolicy() {
    }

    public static AccountType resolveAccountType(UserEligibility eligibility) {
        if (eligibility == null || !eligibility.hasDob() || eligibility.ageYears() == null) {
            return null;
        }
        return eligibility.ageYears() < 18 ? AccountType.MINOR : AccountType.MAJOR;
    }

    public static boolean canCreate(AccountType accountType, GroupType groupType) {
        if (accountType == null || groupType == null) {
            return false;
        }
        return switch (groupType) {
            case COMMON -> true;
            case MAJOR_ONLY -> accountType == AccountType.MAJOR;
            case MINOR_ONLY -> accountType == AccountType.MINOR;
        };
    }

    public static boolean canJoin(AccountType accountType, GroupType groupType) {
        if (accountType == null || groupType == null) {
            return false;
        }
        return switch (groupType) {
            case COMMON -> true;
            case MAJOR_ONLY -> accountType == AccountType.MAJOR;
            case MINOR_ONLY -> accountType == AccountType.MINOR;
        };
    }
}
