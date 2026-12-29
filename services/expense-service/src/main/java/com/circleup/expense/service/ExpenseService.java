package com.circleup.expense.service;

import com.circleup.expense.client.NotificationEventPublisher;
import com.circleup.expense.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.expense.domain.Expense;
import com.circleup.expense.domain.ExpenseSplit;
import com.circleup.expense.domain.MoneyPolicy;
import com.circleup.expense.domain.SplitType;
import com.circleup.expense.repository.ExpenseRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * Application service for managing group expenses and splits.
 */
@Service
@Transactional
public class ExpenseService {

	private final ExpenseRepository expenseRepository;
	private final EqualSplitCalculator equalSplitCalculator;
	private final FixedSplitCalculator fixedSplitCalculator;
	private final PercentageSplitCalculator percentageSplitCalculator;
	private final CustomSplitCalculator customSplitCalculator;
	private final NotificationEventPublisher notificationPublisher;

	public ExpenseService(
			ExpenseRepository expenseRepository,
			EqualSplitCalculator equalSplitCalculator,
			FixedSplitCalculator fixedSplitCalculator,
			PercentageSplitCalculator percentageSplitCalculator,
			CustomSplitCalculator customSplitCalculator) {
		this(
				expenseRepository,
				equalSplitCalculator,
				fixedSplitCalculator,
				percentageSplitCalculator,
				customSplitCalculator,
				(NotificationEventPublisher) null
		);
	}

	@Autowired
	public ExpenseService(
			ExpenseRepository expenseRepository,
			EqualSplitCalculator equalSplitCalculator,
			FixedSplitCalculator fixedSplitCalculator,
			PercentageSplitCalculator percentageSplitCalculator,
			CustomSplitCalculator customSplitCalculator,
			ObjectProvider<NotificationEventPublisher> notificationPublisherProvider) {
		this(
				expenseRepository,
				equalSplitCalculator,
				fixedSplitCalculator,
				percentageSplitCalculator,
				customSplitCalculator,
				notificationPublisherProvider != null ? notificationPublisherProvider.getIfAvailable() : null
		);
	}

	ExpenseService(
			ExpenseRepository expenseRepository,
			EqualSplitCalculator equalSplitCalculator,
			FixedSplitCalculator fixedSplitCalculator,
			PercentageSplitCalculator percentageSplitCalculator,
			CustomSplitCalculator customSplitCalculator,
			NotificationEventPublisher notificationPublisher) {
		this.expenseRepository = expenseRepository;
		this.equalSplitCalculator = equalSplitCalculator;
		this.fixedSplitCalculator = fixedSplitCalculator;
		this.percentageSplitCalculator = percentageSplitCalculator;
		this.customSplitCalculator = customSplitCalculator;
		this.notificationPublisher = notificationPublisher;
	}

	/**
	 * Creates and persists a new group expense using the split strategy in {@code command}.
	 */
	public Expense createExpense(SaveExpenseCommand command) {
		return createExpense(command, null);
	}

	/**
	 * Creates and persists a new group expense and publishes {@code EXPENSE_CREATED}
	 * notifications post-commit to involved users (excluding {@code actorUserId}).
	 */
	public Expense createExpense(SaveExpenseCommand command, UUID actorUserId) {
		Objects.requireNonNull(command, "Expense command must not be null");
		validateExpenseMetadata(command.groupId(), command.description(), command.expenseDate());
		Objects.requireNonNull(command.splitType(), "Split type must not be null");

		BigDecimal normalizedTotal = MoneyPolicy.round(
				SplitValidationSupport.requirePositiveTotal(command.totalAmount())
		);
		List<ExpenseSplit> splits = calculateSplits(command, normalizedTotal);
		Expense saved = saveExpenseWithSplits(
				command.groupId(),
				command.description(),
				normalizedTotal,
				command.splitType(),
				command.paidByUserId(),
				command.expenseDate(),
				splits
		);
		publishExpenseCreated(saved, actorUserId);
		return saved;
	}

	/**
	 * Updates an existing expense and replaces its splits atomically.
	 */
	public Expense updateExpense(UUID expenseId, SaveExpenseCommand command) {
		return updateExpense(expenseId, command, null);
	}

	/**
	 * Updates an existing expense and replaces its splits atomically, publishing
	 * {@code EXPENSE_UPDATED} post-commit when material fields or splits changed.
	 */
	public Expense updateExpense(UUID expenseId, SaveExpenseCommand command, UUID actorUserId) {
		Objects.requireNonNull(expenseId, "Expense ID must not be null");
		Objects.requireNonNull(command, "Expense command must not be null");
		validateExpenseMetadata(command.groupId(), command.description(), command.expenseDate());
		Objects.requireNonNull(command.splitType(), "Split type must not be null");

		Expense existing = expenseRepository.findWithSplitsById(expenseId)
				.orElseThrow(() -> new ExpenseNotFoundException(expenseId));
		if (!existing.getGroupId().equals(command.groupId())) {
			throw new IllegalArgumentException("Expense group ID cannot be changed");
		}

		BigDecimal normalizedTotal = MoneyPolicy.round(
				SplitValidationSupport.requirePositiveTotal(command.totalAmount())
		);
		String trimmedDescription = command.description().trim();
		List<ExpenseSplit> newSplits = calculateSplits(command, normalizedTotal);

		String previousDescription = existing.getDescription();
		BigDecimal previousTotal = existing.getTotalAmount();
		SplitType previousSplitType = existing.getSplitType();
		UUID previousPaidByUserId = existing.getPaidByUserId();
		LocalDate previousExpenseDate = existing.getExpenseDate();
		Map<UUID, BigDecimal> previousSplitMap = toSplitAmountMap(existing.getSplits());
		Map<UUID, BigDecimal> newSplitMap = toSplitAmountMap(newSplits);

		boolean changed = !Objects.equals(previousDescription, trimmedDescription)
				|| !amountsEqual(previousTotal, normalizedTotal)
				|| previousSplitType != command.splitType()
				|| !Objects.equals(previousPaidByUserId, command.paidByUserId())
				|| !Objects.equals(previousExpenseDate, command.expenseDate())
				|| !splitMapsEqual(previousSplitMap, newSplitMap);

		existing.setDescription(trimmedDescription);
		existing.setTotalAmount(normalizedTotal);
		existing.setSplitType(command.splitType());
		existing.setPaidByUserId(command.paidByUserId());
		existing.setExpenseDate(command.expenseDate());

		// Flush orphan deletions before inserting replacements so unique (expense_id, user_id) constraint holds.
		existing.clearSplits();
		expenseRepository.saveAndFlush(existing);

		for (ExpenseSplit split : newSplits) {
			existing.addSplit(split);
		}
		Expense saved = expenseRepository.save(existing);

		if (changed) {
			Set<UUID> recipients = new LinkedHashSet<>();
			if (previousPaidByUserId != null) {
				recipients.add(previousPaidByUserId);
			}
			if (saved.getPaidByUserId() != null) {
				recipients.add(saved.getPaidByUserId());
			}
			recipients.addAll(previousSplitMap.keySet());
			recipients.addAll(newSplitMap.keySet());
			publishExpenseUpdated(saved, recipients, actorUserId);
		}
		return saved;
	}

	/**
	 * Deletes an existing expense and cascades removal to its splits.
	 */
	public void deleteExpense(UUID expenseId) {
		Objects.requireNonNull(expenseId, "Expense ID must not be null");
		Expense existing = expenseRepository.findById(expenseId)
				.orElseThrow(() -> new ExpenseNotFoundException(expenseId));
		expenseRepository.delete(existing);
	}

	/**
	 * Creates and persists a new group expense split equally among {@code participantUserIds}.
	 */
	public Expense createEqualExpense(
			UUID groupId,
			String description,
			BigDecimal totalAmount,
			UUID paidByUserId,
			LocalDate expenseDate,
			List<UUID> participantUserIds) {
		validateExpenseMetadata(groupId, description, expenseDate);
		BigDecimal normalizedTotal = SplitValidationSupport.requirePositiveTotal(totalAmount);
		List<ExpenseSplit> splits = equalSplitCalculator.calculate(
				normalizedTotal,
				paidByUserId,
				participantUserIds
		);
		return saveExpenseWithSplits(groupId, description, normalizedTotal, SplitType.EQUAL, paidByUserId, expenseDate, splits);
	}

	/**
	 * Creates and persists a new group expense using explicit fixed member amounts.
	 */
	public Expense createFixedExpense(
			UUID groupId,
			String description,
			BigDecimal totalAmount,
			UUID paidByUserId,
			LocalDate expenseDate,
			List<FixedSplitShare> allocations) {
		validateExpenseMetadata(groupId, description, expenseDate);
		BigDecimal normalizedTotal = SplitValidationSupport.requirePositiveTotal(totalAmount);
		List<ExpenseSplit> splits = fixedSplitCalculator.calculate(
				normalizedTotal,
				paidByUserId,
				allocations
		);
		return saveExpenseWithSplits(groupId, description, normalizedTotal, SplitType.FIXED, paidByUserId, expenseDate, splits);
	}

	/**
	 * Creates and persists a new group expense split by participant percentages summing to 100.00%.
	 */
	public Expense createPercentageExpense(
			UUID groupId,
			String description,
			BigDecimal totalAmount,
			UUID paidByUserId,
			LocalDate expenseDate,
			List<PercentageSplitShare> allocations) {
		validateExpenseMetadata(groupId, description, expenseDate);
		BigDecimal normalizedTotal = SplitValidationSupport.requirePositiveTotal(totalAmount);
		List<ExpenseSplit> splits = percentageSplitCalculator.calculate(
				normalizedTotal,
				paidByUserId,
				allocations
		);
		return saveExpenseWithSplits(groupId, description, normalizedTotal, SplitType.PERCENTAGE, paidByUserId, expenseDate, splits);
	}

	/**
	 * Creates and persists a new group expense with manually assigned custom member amounts.
	 */
	public Expense createCustomExpense(
			UUID groupId,
			String description,
			BigDecimal totalAmount,
			UUID paidByUserId,
			LocalDate expenseDate,
			List<CustomSplitShare> allocations) {
		validateExpenseMetadata(groupId, description, expenseDate);
		BigDecimal normalizedTotal = SplitValidationSupport.requirePositiveTotal(totalAmount);
		List<ExpenseSplit> splits = customSplitCalculator.calculate(
				normalizedTotal,
				paidByUserId,
				allocations
		);
		return saveExpenseWithSplits(groupId, description, normalizedTotal, SplitType.CUSTOM, paidByUserId, expenseDate, splits);
	}

	@Transactional(readOnly = true)
	public List<Expense> getExpensesForGroup(UUID groupId) {
		Objects.requireNonNull(groupId, "Group ID must not be null");
		return expenseRepository.findByGroupIdOrderByExpenseDateDescCreatedAtDesc(groupId);
	}

	@Transactional(readOnly = true)
	public Expense getExpense(UUID expenseId) {
		Objects.requireNonNull(expenseId, "Expense ID must not be null");
		return expenseRepository.findWithSplitsById(expenseId)
				.orElseThrow(() -> new ExpenseNotFoundException(expenseId));
	}

	private List<ExpenseSplit> calculateSplits(SaveExpenseCommand command, BigDecimal normalizedTotal) {
		List<SaveExpenseCommand.ParticipantInput> participants = command.participants();
		if (participants == null || participants.isEmpty()) {
			throw new IllegalArgumentException("At least one participant split is required");
		}
		if (participants.stream().anyMatch(Objects::isNull)) {
			throw new IllegalArgumentException("Participant split entries must not contain null");
		}

		return switch (command.splitType()) {
			case EQUAL -> equalSplitCalculator.calculate(
					normalizedTotal,
					command.paidByUserId(),
					participants.stream().map(SaveExpenseCommand.ParticipantInput::userId).toList()
			);
			case FIXED -> fixedSplitCalculator.calculate(
					normalizedTotal,
					command.paidByUserId(),
					participants.stream()
							.map(p -> new FixedSplitShare(p.userId(), p.amount()))
							.toList()
			);
			case PERCENTAGE -> percentageSplitCalculator.calculate(
					normalizedTotal,
					command.paidByUserId(),
					participants.stream()
							.map(p -> new PercentageSplitShare(p.userId(), p.percentage()))
							.toList()
			);
			case CUSTOM -> customSplitCalculator.calculate(
					normalizedTotal,
					command.paidByUserId(),
					participants.stream()
							.map(p -> new CustomSplitShare(p.userId(), p.amount()))
							.toList()
			);
		};
	}

	private void validateExpenseMetadata(UUID groupId, String description, LocalDate expenseDate) {
		Objects.requireNonNull(groupId, "Group ID must not be null");
		Objects.requireNonNull(expenseDate, "Expense date must not be null");
		if (description == null || description.isBlank()) {
			throw new IllegalArgumentException("Expense description must not be blank");
		}
	}

	private Expense saveExpenseWithSplits(
			UUID groupId,
			String description,
			BigDecimal normalizedTotal,
			SplitType splitType,
			UUID paidByUserId,
			LocalDate expenseDate,
			List<ExpenseSplit> splits) {
		Expense expense = new Expense(
				groupId,
				description.trim(),
				normalizedTotal,
				splitType,
				paidByUserId,
				expenseDate
		);
		for (ExpenseSplit split : splits) {
			expense.addSplit(split);
		}
		return expenseRepository.save(expense);
	}

	private void publishExpenseCreated(Expense expense, UUID actorUserId) {
		if (notificationPublisher == null || expense.getId() == null) {
			return;
		}
		Set<UUID> recipients = new LinkedHashSet<>();
		if (expense.getPaidByUserId() != null) {
			recipients.add(expense.getPaidByUserId());
		}
		for (ExpenseSplit split : expense.getSplits()) {
			if (split.getUserId() != null) {
				recipients.add(split.getUserId());
			}
		}
		String actorStr = actorUserId != null ? actorUserId.toString() : null;
		String expenseIdStr = expense.getId().toString();
		String groupIdStr = expense.getGroupId().toString();
		for (UUID recipientId : recipients) {
			if (recipientId.equals(actorUserId)) {
				continue;
			}
			String recipientStr = recipientId.toString();
			notificationPublisher.publishAfterCommit(new NotificationPayload(
					recipientStr,
					actorStr,
					NotificationType.EXPENSE_CREATED,
					"New expense added",
					"A new expense was added in your group.",
					NotificationReferenceType.EXPENSE,
					expenseIdStr,
					groupIdStr,
					"EXPENSE_CREATED:" + expenseIdStr + ":" + recipientStr
			));
		}
	}

	private void publishExpenseUpdated(Expense expense, Set<UUID> recipients, UUID actorUserId) {
		if (notificationPublisher == null || expense.getId() == null) {
			return;
		}
		// Capture event identity once per committed mutation; reused verbatim on retries.
		long eventEpochMilli = Instant.now().toEpochMilli();
		String actorStr = actorUserId != null ? actorUserId.toString() : null;
		String expenseIdStr = expense.getId().toString();
		String groupIdStr = expense.getGroupId().toString();
		for (UUID recipientId : recipients) {
			if (recipientId.equals(actorUserId)) {
				continue;
			}
			String recipientStr = recipientId.toString();
			notificationPublisher.publishAfterCommit(new NotificationPayload(
					recipientStr,
					actorStr,
					NotificationType.EXPENSE_UPDATED,
					"Expense updated",
					"An expense you are part of was updated.",
					NotificationReferenceType.EXPENSE,
					expenseIdStr,
					groupIdStr,
					"EXPENSE_UPDATED:" + expenseIdStr + ":" + recipientStr + ":" + eventEpochMilli
			));
		}
	}

	private static Map<UUID, BigDecimal> toSplitAmountMap(List<ExpenseSplit> splits) {
		Map<UUID, BigDecimal> map = new HashMap<>();
		if (splits == null) {
			return map;
		}
		for (ExpenseSplit split : splits) {
			if (split.getUserId() != null) {
				map.put(split.getUserId(), split.getShareAmount() != null ? MoneyPolicy.round(split.getShareAmount()) : null);
			}
		}
		return map;
	}

	private static boolean amountsEqual(BigDecimal a, BigDecimal b) {
		if (a == null && b == null) {
			return true;
		}
		if (a == null || b == null) {
			return false;
		}
		return a.compareTo(b) == 0;
	}

	private static boolean splitMapsEqual(Map<UUID, BigDecimal> a, Map<UUID, BigDecimal> b) {
		if (a.size() != b.size()) {
			return false;
		}
		for (Map.Entry<UUID, BigDecimal> entry : a.entrySet()) {
			if (!b.containsKey(entry.getKey())) {
				return false;
			}
			if (!amountsEqual(entry.getValue(), b.get(entry.getKey()))) {
				return false;
			}
		}
		return true;
	}
}
