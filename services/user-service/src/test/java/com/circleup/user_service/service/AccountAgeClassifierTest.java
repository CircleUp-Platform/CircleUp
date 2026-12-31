package com.circleup.user_service.service;

import com.circleup.user_service.entity.AccountType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AccountAgeClassifierTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 30);

    @Test
    void classifiesUnder18AsMinor() {
        LocalDate oneDayBefore18 = TODAY.minusYears(18).plusDays(1);
        assertEquals(AccountType.MINOR, AccountAgeClassifier.classify(oneDayBefore18, TODAY));
        assertEquals(AccountType.MINOR, AccountAgeClassifier.classify(TODAY.minusYears(13), TODAY));
    }

    @Test
    void classifiesExact18thBirthdayAsMajor() {
        LocalDate exact18 = TODAY.minusYears(18);
        assertEquals(AccountType.MAJOR, AccountAgeClassifier.classify(exact18, TODAY));
    }

    @Test
    void classifiesOver18AsMajor() {
        assertEquals(AccountType.MAJOR, AccountAgeClassifier.classify(TODAY.minusYears(25), TODAY));
    }

    @Test
    void handlesLeapYearBirthday() {
        LocalDate dob = LocalDate.of(2008, 2, 29);
        assertEquals(AccountType.MINOR, AccountAgeClassifier.classify(dob, LocalDate.of(2026, 2, 28)));
        assertEquals(AccountType.MAJOR, AccountAgeClassifier.classify(dob, LocalDate.of(2026, 3, 1)));
    }

    @Test
    void rejectsInvalidDateOfBirth() {
        assertThrows(IllegalArgumentException.class, () -> AccountAgeClassifier.classify(TODAY.plusDays(1), TODAY));
        assertThrows(IllegalArgumentException.class, () -> AccountAgeClassifier.classify(TODAY.minusYears(151), TODAY));
        assertNull(AccountAgeClassifier.classifyOrNull(null));
    }
}
