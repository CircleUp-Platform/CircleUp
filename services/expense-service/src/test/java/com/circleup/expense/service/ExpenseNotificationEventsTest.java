package com.circleup.expense.service;

import java.lang.reflect.Field;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.circleup.expense.client.NotificationEventPublisher;
import com.circleup.expense.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.expense.domain.BalanceStatus;
import com.circleup.expense.domain.Expense;
import com.circleup.expense.domain.ExpenseSplit;
import com.circleup.expense.domain.GroupBalanceLock;
import com.circleup.expense.domain.Settlement;
import com.circleup.expense.domain.SplitType;
import com.circleup.expense.repository.ExpenseRepository;
import com.circleup.expense.repository.GroupBalanceLockRepository;
import com.circleup.expense.repository.SettlementRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ExpenseNotificationEventsTest {

	private ExpenseRepository expenseRepository;
	private GroupBalanceLockRepository lockRepository;
	private SettlementRepository settlementRepository;
	private BalanceService balanceService;
	private NotificationEventPublisher notificationPublisher;
	private ExpenseService expenseService;
	private SettlementTransactionService settlementTxService;

	@BeforeEach
	void setUp() {
		expenseRepository = mock(ExpenseRepository.class);
		lockRepository = mock(GroupBalanceLockRepository.class);
		settlementRepository = mock(SettlementRepository.class);
		balanceService = mock(BalanceService.class);
		notificationPublisher = mock(NotificationEventPublisher.class);

		expenseService = new ExpenseService(
				expenseRepository,
				new EqualSplitCalculator(),
				new FixedSplitCalculator(),
				new PercentageSplitCalculator(),
				new CustomSplitCalculator(),
				notificationPublisher
		);
		settlementTxService = new SettlementTransactionService(
				lockRepository,
				settlementRepository,
				balanceService,
				notificationPublisher
		);
	}

	@Test
	void createExpenseNotifiesOnlyInvolvedParticipantsExcludingActor() {
		UUID groupId = UUID.randomUUID();
		UUID expenseId = UUID.randomUUID();
		UUID actorPayer = UUID.randomUUID();
		UUID userB = UUID.randomUUID();
		UUID userC = UUID.randomUUID();

		when(expenseRepository.save(any(Expense.class))).thenAnswer(inv -> {
			Expense e = inv.getArgument(0);
			setField(e, "id", expenseId);
			return e;
		});

		SaveExpenseCommand cmd = new SaveExpenseCommand(
				groupId,
				"Dinner",
				new BigDecimal("90.00"),
				SplitType.EQUAL,
				actorPayer,
				LocalDate.of(2026, 12, 27),
				List.of(
						new SaveExpenseCommand.ParticipantInput(actorPayer, null, null),
						new SaveExpenseCommand.ParticipantInput(userB, null, null),
						new SaveExpenseCommand.ParticipantInput(userC, null, null)
				)
		);

		expenseService.createExpense(cmd, actorPayer);

		ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(notificationPublisher, times(2)).publishAfterCommit(captor.capture());
		List<NotificationPayload> sent = captor.getAllValues();
		assertThat(sent).extracting(NotificationPayload::recipientUserId)
				.containsExactlyInAnyOrder(userB.toString(), userC.toString());
		assertThat(sent).allSatisfy(p -> {
			assertThat(p.type()).isEqualTo(NotificationType.EXPENSE_CREATED);
			assertThat(p.actorUserId()).isEqualTo(actorPayer.toString());
			assertThat(p.referenceType()).isEqualTo(NotificationReferenceType.EXPENSE);
			assertThat(p.referenceId()).isEqualTo(expenseId.toString());
			assertThat(p.groupId()).isEqualTo(groupId.toString());
			assertThat(p.dedupKey()).isEqualTo("EXPENSE_CREATED:" + expenseId + ":" + p.recipientUserId());
			assertThat(p.body()).doesNotContain("90.00");
		});
	}

	@Test
	void updateExpenseSkipsNotificationOnNoOpUpdate() throws Exception {
		UUID groupId = UUID.randomUUID();
		UUID expenseId = UUID.randomUUID();
		UUID userA = UUID.randomUUID();
		UUID userB = UUID.randomUUID();
		LocalDate date = LocalDate.of(2026, 12, 27);

		Expense existing = new Expense(groupId, "Lunch", new BigDecimal("50.00"), SplitType.EQUAL, userA, date);
		setField(existing, "id", expenseId);
		existing.addSplit(new ExpenseSplit(userA, new BigDecimal("25.00")));
		existing.addSplit(new ExpenseSplit(userB, new BigDecimal("25.00")));

		when(expenseRepository.findWithSplitsById(expenseId)).thenReturn(Optional.of(existing));
		when(expenseRepository.saveAndFlush(any(Expense.class))).thenAnswer(inv -> inv.getArgument(0));
		when(expenseRepository.save(any(Expense.class))).thenAnswer(inv -> inv.getArgument(0));

		SaveExpenseCommand sameCmd = new SaveExpenseCommand(
				groupId, "Lunch", new BigDecimal("50.00"), SplitType.EQUAL, userA, date,
				List.of(
						new SaveExpenseCommand.ParticipantInput(userA, null, null),
						new SaveExpenseCommand.ParticipantInput(userB, null, null)
				)
		);

		expenseService.updateExpense(expenseId, sameCmd, userA);

		verifyNoInteractions(notificationPublisher);
	}

	@Test
	void updateExpenseNotifiesPreviousAndNewParticipantsExcludingActor() throws Exception {
		UUID groupId = UUID.randomUUID();
		UUID expenseId = UUID.randomUUID();
		UUID actor = UUID.randomUUID();
		UUID removedUser = UUID.randomUUID();
		UUID addedUser = UUID.randomUUID();
		LocalDate date = LocalDate.of(2026, 12, 27);

		Expense existing = new Expense(groupId, "Hotel", new BigDecimal("100.00"), SplitType.EQUAL, actor, date);
		setField(existing, "id", expenseId);
		existing.addSplit(new ExpenseSplit(actor, new BigDecimal("50.00")));
		existing.addSplit(new ExpenseSplit(removedUser, new BigDecimal("50.00")));

		when(expenseRepository.findWithSplitsById(expenseId)).thenReturn(Optional.of(existing));
		when(expenseRepository.saveAndFlush(any(Expense.class))).thenAnswer(inv -> inv.getArgument(0));
		when(expenseRepository.save(any(Expense.class))).thenAnswer(inv -> inv.getArgument(0));

		SaveExpenseCommand updatedCmd = new SaveExpenseCommand(
				groupId, "Hotel Updated", new BigDecimal("120.00"), SplitType.EQUAL, actor, date,
				List.of(
						new SaveExpenseCommand.ParticipantInput(actor, null, null),
						new SaveExpenseCommand.ParticipantInput(addedUser, null, null)
				)
		);

		expenseService.updateExpense(expenseId, updatedCmd, actor);

		ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(notificationPublisher, times(2)).publishAfterCommit(captor.capture());
		List<NotificationPayload> sent = captor.getAllValues();
		assertThat(sent).extracting(NotificationPayload::recipientUserId)
				.containsExactlyInAnyOrder(removedUser.toString(), addedUser.toString());
		assertThat(sent).allSatisfy(p -> {
			assertThat(p.type()).isEqualTo(NotificationType.EXPENSE_UPDATED);
			assertThat(p.actorUserId()).isEqualTo(actor.toString());
			assertThat(p.dedupKey()).matches("^EXPENSE_UPDATED:" + expenseId + ":" + p.recipientUserId() + ":\\d{13}$");
		});
	}

	@Test
	void settlementRecordedNotifiesCounterpartyExcludingActor() throws Exception {
		UUID groupId = UUID.randomUUID();
		UUID settlementId = UUID.randomUUID();
		UUID payer = UUID.randomUUID();
		UUID payee = UUID.randomUUID();

		when(lockRepository.findForUpdateByGroupId(groupId)).thenReturn(Optional.of(mock(GroupBalanceLock.class)));
		when(balanceService.getGroupBalances(groupId)).thenReturn(new BalanceService.GroupBalanceSnapshot(
				groupId,
				new BigDecimal("40.00"),
				BigDecimal.ZERO,
				BigDecimal.ZERO,
				List.of(
						new BalanceService.ParticipantBalance(payer, BigDecimal.ZERO, new BigDecimal("40.00"), BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("-40.00"), BalanceStatus.DEBTOR),
						new BalanceService.ParticipantBalance(payee, new BigDecimal("40.00"), BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("40.00"), BalanceStatus.CREDITOR)
				),
				Set.of(payer, payee),
				List.of()
		));
		when(settlementRepository.saveAndFlush(any(Settlement.class))).thenAnswer(inv -> {
			Settlement s = inv.getArgument(0);
			setField(s, "id", settlementId);
			return s;
		});

		RecordSettlementCommand cmd = new RecordSettlementCommand(
				groupId, payer, payee, new BigDecimal("40.00"), "Private note", "idem-1", payer
		);

		settlementTxService.recordInTransaction(cmd);

		ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(notificationPublisher, times(1)).publishAfterCommit(captor.capture());
		NotificationPayload payload = captor.getValue();
		assertThat(payload.type()).isEqualTo(NotificationType.SETTLEMENT_RECORDED);
		assertThat(payload.recipientUserId()).isEqualTo(payee.toString());
		assertThat(payload.actorUserId()).isEqualTo(payer.toString());
		assertThat(payload.referenceType()).isEqualTo(NotificationReferenceType.SETTLEMENT);
		assertThat(payload.referenceId()).isEqualTo(settlementId.toString());
		assertThat(payload.groupId()).isEqualTo(groupId.toString());
		assertThat(payload.dedupKey()).isEqualTo("SETTLEMENT_RECORDED:" + settlementId + ":" + payee);
		assertThat(payload.body()).doesNotContain("Private note").doesNotContain("40.00");
	}

	@Test
	void thirdPartySettlementRecorderNotifiesBothPayerAndPayee() throws Exception {
		UUID groupId = UUID.randomUUID();
		UUID settlementId = UUID.randomUUID();
		UUID payer = UUID.randomUUID();
		UUID payee = UUID.randomUUID();
		UUID thirdParty = UUID.randomUUID();

		when(lockRepository.findForUpdateByGroupId(groupId)).thenReturn(Optional.of(mock(GroupBalanceLock.class)));
		when(balanceService.getGroupBalances(groupId)).thenReturn(new BalanceService.GroupBalanceSnapshot(
				groupId,
				new BigDecimal("25.00"),
				BigDecimal.ZERO,
				BigDecimal.ZERO,
				List.of(
						new BalanceService.ParticipantBalance(payer, BigDecimal.ZERO, new BigDecimal("25.00"), BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("-25.00"), BalanceStatus.DEBTOR),
						new BalanceService.ParticipantBalance(payee, new BigDecimal("25.00"), BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("25.00"), BalanceStatus.CREDITOR)
				),
				Set.of(payer, payee),
				List.of()
		));
		when(settlementRepository.saveAndFlush(any(Settlement.class))).thenAnswer(inv -> {
			Settlement s = inv.getArgument(0);
			setField(s, "id", settlementId);
			return s;
		});

		RecordSettlementCommand cmd = new RecordSettlementCommand(
				groupId, payer, payee, new BigDecimal("25.00"), null, null, thirdParty
		);

		settlementTxService.recordInTransaction(cmd);

		ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
		verify(notificationPublisher, times(2)).publishAfterCommit(captor.capture());
		assertThat(captor.getAllValues()).extracting(NotificationPayload::recipientUserId)
				.containsExactlyInAnyOrder(payer.toString(), payee.toString());
	}

	private static void setField(Object target, String fieldName, Object value) {
		try {
			Field field = target.getClass().getDeclaredField(fieldName);
			field.setAccessible(true);
			field.set(target, value);
		} catch (ReflectiveOperationException ex) {
			throw new RuntimeException(ex);
		}
	}
}
