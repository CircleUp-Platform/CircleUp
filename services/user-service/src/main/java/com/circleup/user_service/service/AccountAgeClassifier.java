package com.circleup.user_service.service;

import com.circleup.user_service.entity.AccountType;
import java.time.LocalDate;
import java.time.Period;
import java.time.ZoneOffset;
import java.util.Objects;

/**
 * Computes {@link AccountType} strictly on the backend from {@code dateOfBirth}.
 * - Age below 18 -> {@link AccountType#MINOR}
 * - Age 18 or above (including the exact 18th birthday) -> {@link AccountType#MAJOR}
 */
public final class AccountAgeClassifier {

    public static final int MAJOR_AGE_YEARS = 18;
    public static final int MAX_SUPPORTED_AGE_YEARS = 150;

    private AccountAgeClassifier() {
    }

    public static AccountType classify(LocalDate dateOfBirth) {
        return classify(dateOfBirth, LocalDate.now(ZoneOffset.UTC));
    }

    public static AccountType classify(LocalDate dateOfBirth, LocalDate today) {
        Objects.requireNonNull(dateOfBirth, "dateOfBirth must not be null");
        Objects.requireNonNull(today, "today must not be null");
        if (dateOfBirth.isAfter(today)) {
            throw new IllegalArgumentException("Date of birth cannot be in the future.");
        }
        if (dateOfBirth.isBefore(today.minusYears(MAX_SUPPORTED_AGE_YEARS))) {
            throw new IllegalArgumentException("Date of birth is outside the supported range.");
        }
        int years = Period.between(dateOfBirth, today).getYears();
        return years < MAJOR_AGE_YEARS ? AccountType.MINOR : AccountType.MAJOR;
    }

    public static AccountType classifyOrNull(LocalDate dateOfBirth) {
        if (dateOfBirth == null) {
            return null;
        }
        return classify(dateOfBirth, LocalDate.now(ZoneOffset.UTC));
    }
}
