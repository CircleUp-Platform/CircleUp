package com.circleup.auth.service;

import com.circleup.auth.exception.AdminOperationNotAllowedException;
import com.circleup.auth.model.AccountType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AccountAgeClassifierTest {

	private static final LocalDate TODAY = LocalDate.of(2026, 12, 30);

	@Test
	void classifiesUnder18AsMinor() {
		assertEquals(AccountType.MINOR, AccountAgeClassifier.classify(TODAY.minusYears(18).plusDays(1), TODAY));
		assertEquals(AccountType.MINOR, AccountAgeClassifier.classify(TODAY.minusYears(15), TODAY));
	}

	@Test
	void classifiesExact18thBirthdayAsMajor() {
		assertEquals(AccountType.MAJOR, AccountAgeClassifier.classify(TODAY.minusYears(18), TODAY));
	}

	@Test
	void classifiesOver18AsMajor() {
		assertEquals(AccountType.MAJOR, AccountAgeClassifier.classify(TODAY.minusYears(30), TODAY));
	}

	@Test
	void rejectsFutureOrTooOldDateOfBirth() {
		assertThrows(AdminOperationNotAllowedException.class, () -> AccountAgeClassifier.classify(TODAY.plusDays(1), TODAY));
		assertThrows(AdminOperationNotAllowedException.class, () -> AccountAgeClassifier.classify(TODAY.minusYears(151), TODAY));
		assertNull(AccountAgeClassifier.classifyOrNull(null));
	}
}
