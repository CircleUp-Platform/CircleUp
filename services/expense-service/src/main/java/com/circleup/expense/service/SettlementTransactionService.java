package com.circleup.expense.service;

import com.circleup.expense.client.NotificationEventPublisher;
import com.circleup.expense.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.expense.domain.MoneyPolicy;
import com.circleup.expense.domain.Settlement;
import com.circleup.expense.domain.SettlementStatus;
import com.circleup.expense.repository.GroupBalanceLockRepository;
import com.circleup.expense.repository.SettlementRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * Transactional core for validating and persisting settlement records under a per-group DB lock.
 */
@Service
class SettlementTransactionService {

	private final GroupBalanceLockRepository lockRepository;
	private final SettlementRepository settlementRepository;
	private final BalanceService balanceService;
	private final NotificationEventPublisher notificationPublisher;

	SettlementTransactionService(
			GroupBalanceLockRepository lockRepository,
			SettlementRepository settlementRepository,
			BalanceService balanceService) {
		this(lockRepository, settlementRepository, balanceService, (NotificationEventPublisher) null);
	}

	@Autowired
	SettlementTransactionService(
			GroupBalanceLockRepository lockRepository,
			SettlementRepository settlementRepository,
			BalanceService balanceService,
			ObjectProvider<NotificationEventPublisher> notificationPublisherProvider) {
		this(
				lockRepository,
				settlementRepository,
				balanceService,
				notificationPublisherProvider != null ? notificationPublisherProvider.getIfAvailable() : null
		);
	}

	SettlementTransactionService(
			GroupBalanceLockRepository lockRepository,
			SettlementRepository settlementRepository,
			BalanceService balanceService,
			NotificationEventPublisher notificationPublisher) {
		this.lockRepository = lockRepository;
		this.settlementRepository = settlementRepository;
		this.balanceService = balanceService;
		this.notificationPublisher = notificationPublisher;
	}

	@Transactional
	public Settlement recordInTransaction(RecordSettlementCommand command) {
		Objects.requireNonNull(command, "Settlement command must not be null");
		UUID groupId = Objects.requireNonNull(command.groupId(), "Group ID must not be null");
		UUID fromUserId = Objects.requireNonNull(command.fromUserId(), "From user ID must not be null");
		UUID toUserId = Objects.requireNonNull(command.toUserId(), "To user ID must not be null");
		BigDecimal normalizedAmount = SplitValidationSupport.requirePositiveTotal(command.amount());

		if (fromUserId.equals(toUserId)) {
			throw new IllegalArgumentException("Payer and recipient must be different users");
		}

		// Acquire row-level pessimistic write lock for this group in the database.
		lockRepository.findForUpdateByGroupId(groupId)
				.orElseThrow(() -> new IllegalStateException("Group balance lock row missing for group: " + groupId));

		String normalizedIdempotencyKey = normalizeOptionalText(command.idempotencyKey());
		if (normalizedIdempotencyKey != null
				&& settlementRepository.existsByGroupIdAndIdempotencyKey(groupId, normalizedIdempotencyKey)) {
			throw new SettlementConflictException(
					"Duplicate settlement request for idempotency key: " + normalizedIdempotencyKey
			);
		}

		BalanceService.GroupBalanceSnapshot snapshot = balanceService.getGroupBalances(groupId);
		if (!snapshot.expenseParticipants().contains(fromUserId)
				|| !snapshot.expenseParticipants().contains(toUserId)) {
			throw new IllegalArgumentException(
					"Both payer and recipient must be participants in the group's expenses"
			);
		}

		BalanceService.ParticipantBalance fromBalance = snapshot.findBalance(fromUserId);
		BalanceService.ParticipantBalance toBalance = snapshot.findBalance(toUserId);

		BigDecimal debtorNet = fromBalance == null ? MoneyPolicy.ZERO : fromBalance.netBalance();
		BigDecimal creditorNet = toBalance == null ? MoneyPolicy.ZERO : toBalance.netBalance();

		if (debtorNet.compareTo(MoneyPolicy.ZERO) >= 0) {
			throw new SettlementConflictException(
					"Participant " + fromUserId + " does not have an outstanding debt in group " + groupId
			);
		}
		if (creditorNet.compareTo(MoneyPolicy.ZERO) <= 0) {
			throw new SettlementConflictException(
					"Participant " + toUserId + " is not owed money in group " + groupId
			);
		}

		BigDecimal debtorOwes = debtorNet.abs();
		BigDecimal maxSettleable = MoneyPolicy.round(debtorOwes.min(creditorNet));
		if (normalizedAmount.compareTo(maxSettleable) > 0) {
			throw new SettlementConflictException(
					"Settlement amount (" + normalizedAmount
							+ ") exceeds maximum settleable outstanding debt (" + maxSettleable + ")"
			);
		}

		SettlementStatus status = normalizedAmount.compareTo(maxSettleable) == 0
				? SettlementStatus.COMPLETED
				: SettlementStatus.PARTIAL;

		String normalizedNote = normalizeOptionalText(command.note());
		Settlement settlement = new Settlement(
				groupId,
				fromUserId,
				toUserId,
				normalizedAmount,
				status,
				normalizedNote,
				normalizedIdempotencyKey,
				command.recordedByUserId(),
				Instant.now()
		);

		try {
			Settlement saved = settlementRepository.saveAndFlush(settlement);
			publishSettlementRecorded(saved, command.recordedByUserId());
			return saved;
		} catch (DataIntegrityViolationException ex) {
			if (normalizedIdempotencyKey != null) {
				throw new SettlementConflictException(
						"Duplicate settlement request for idempotency key: " + normalizedIdempotencyKey
				);
			}
			throw ex;
		}
	}

	private void publishSettlementRecorded(Settlement settlement, UUID actorUserId) {
		if (notificationPublisher == null || settlement.getId() == null) {
			return;
		}
		Set<UUID> recipients = new LinkedHashSet<>();
		if (settlement.getFromUserId() != null) {
			recipients.add(settlement.getFromUserId());
		}
		if (settlement.getToUserId() != null) {
			recipients.add(settlement.getToUserId());
		}
		String actorStr = actorUserId != null ? actorUserId.toString() : null;
		String settlementIdStr = settlement.getId().toString();
		String groupIdStr = settlement.getGroupId().toString();
		for (UUID recipientId : recipients) {
			if (recipientId.equals(actorUserId)) {
				continue;
			}
			String recipientStr = recipientId.toString();
			notificationPublisher.publishAfterCommit(new NotificationPayload(
					recipientStr,
					actorStr,
					NotificationType.SETTLEMENT_RECORDED,
					"Settlement recorded",
					"A settlement involving you has been recorded.",
					NotificationReferenceType.SETTLEMENT,
					settlementIdStr,
					groupIdStr,
					"SETTLEMENT_RECORDED:" + settlementIdStr + ":" + recipientStr
			));
		}
	}

	private String normalizeOptionalText(String value) {
		if (value == null) {
			return null;
		}
		String trimmed = value.trim();
		return trimmed.isEmpty() ? null : trimmed;
	}
}
