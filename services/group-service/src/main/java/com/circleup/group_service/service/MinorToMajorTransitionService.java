package com.circleup.group_service.service;

import com.circleup.group_service.client.NotificationEventPublisher;
import com.circleup.group_service.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.group_service.client.PlatformRuleClient;
import com.circleup.group_service.entity.AccountType;
import com.circleup.group_service.entity.AdminRoleTransfer;
import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.entity.GroupType;
import com.circleup.group_service.entity.Invitation;
import com.circleup.group_service.exception.GroupNotFoundException;
import com.circleup.group_service.exception.GroupOperationForbiddenException;
import com.circleup.group_service.exception.InvalidInvitationStateException;
import com.circleup.group_service.exception.MemberNotFoundException;
import com.circleup.group_service.repository.AdminRoleTransferRepository;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.repository.InvitationRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

/**
 * Handles idempotent MINOR -> MAJOR transitions for {@link GroupType#MINOR_ONLY} groups:
 * <ul>
 *   <li>Regular MINOR member turns 18 -> removed immediately from MINOR_ONLY groups (kept in COMMON).</li>
 *   <li>MINOR admin turns 18 with another eligible MINOR admin -> removed immediately; other admin retains role.</li>
 *   <li>Sole MINOR admin turns 18 with eligible MINOR members remaining -> 48-hour transfer grace period + notification.</li>
 *   <li>After 48 hours without manual transfer -> randomly promotes an eligible MINOR member and removes former admin.</li>
 *   <li>If no eligible MINOR members remain -> safely archives/deletes the MINOR_ONLY group and cancels pending invites.</li>
 * </ul>
 * Never touches friendships or COMMON group memberships.
 */
@Service
public class MinorToMajorTransitionService {

    private static final Logger log = LoggerFactory.getLogger(MinorToMajorTransitionService.class);
    public static final Duration ADMIN_TRANSFER_GRACE_PERIOD = Duration.ofHours(48);

    private final GroupRepository groupRepository;
    private final GroupMembershipRepository membershipRepository;
    private final InvitationRepository invitationRepository;
    private final AdminRoleTransferRepository transferRepository;
    private final PlatformRuleClient platformRuleClient;
    private final NotificationEventPublisher notificationPublisher;
    private final Clock clock;
    private final SecureRandom secureRandom = new SecureRandom();

    @Autowired
    public MinorToMajorTransitionService(
            GroupRepository groupRepository,
            GroupMembershipRepository membershipRepository,
            InvitationRepository invitationRepository,
            AdminRoleTransferRepository transferRepository,
            PlatformRuleClient platformRuleClient,
            NotificationEventPublisher notificationPublisher
    ) {
        this(groupRepository, membershipRepository, invitationRepository, transferRepository,
                platformRuleClient, notificationPublisher, Clock.systemUTC());
    }

    public MinorToMajorTransitionService(
            GroupRepository groupRepository,
            GroupMembershipRepository membershipRepository,
            InvitationRepository invitationRepository,
            AdminRoleTransferRepository transferRepository,
            PlatformRuleClient platformRuleClient,
            NotificationEventPublisher notificationPublisher,
            Clock clock
    ) {
        this.groupRepository = Objects.requireNonNull(groupRepository);
        this.membershipRepository = Objects.requireNonNull(membershipRepository);
        this.invitationRepository = Objects.requireNonNull(invitationRepository);
        this.transferRepository = Objects.requireNonNull(transferRepository);
        this.platformRuleClient = platformRuleClient;
        this.notificationPublisher = notificationPublisher;
        this.clock = Objects.requireNonNull(clock);
    }

    /**
     * Idempotently processes a user who has turned 18 (MINOR -> MAJOR).
     * Removes them from MINOR_ONLY groups (or starts the 48-hour admin transfer grace period
     * if they are the sole remaining admin with eligible MINOR members). Keeps them in COMMON groups.
     */
    @Transactional
    public void handleUserTurnedMajor(String userId) {
        if (userId == null || userId.isBlank()) {
            return;
        }
        Instant now = clock.instant();
        List<GroupMembership> memberships = membershipRepository.findByUserId(userId);

        for (GroupMembership membership : memberships) {
            Optional<Group> groupOpt = groupRepository.findByIdForUpdate(membership.getGroupId());
            if (groupOpt.isEmpty()) {
                continue;
            }
            Group group = groupOpt.get();
            if (!GroupService.STATUS_ACTIVE.equals(group.getStatus())) {
                continue;
            }
            if (group.getGroupType() != GroupType.MINOR_ONLY) {
                // COMMON and MAJOR_ONLY groups are never stripped on MINOR -> MAJOR transition.
                continue;
            }

            if (!GroupService.ROLE_OWNER.equals(membership.getRole())) {
                membershipRepository.delete(membership);
                notifyRemovedAfterTurning18(group, userId, membership.getMembershipId());
                continue;
            }

            // Admin (OWNER) of a MINOR_ONLY group turned 18.
            List<GroupMembership> allMembers = membershipRepository.findByGroupId(group.getGroupId());
            List<GroupMembership> eligibleMinorOthers = allMembers.stream()
                    .filter(m -> !userId.equals(m.getUserId()))
                    .filter(this::isEligibleMinorMember)
                    .toList();

            if (eligibleMinorOthers.isEmpty()) {
                // No eligible MINOR members remain -> safely delete/archive the group.
                safelyDeleteEmptyMinorOnlyGroup(group, allMembers, now);
                continue;
            }

            boolean hasAnotherMinorAdmin = eligibleMinorOthers.stream()
                    .anyMatch(m -> GroupService.ROLE_OWNER.equals(m.getRole()));

            if (hasAnotherMinorAdmin) {
                // Multiple admins: unaffected MINOR admin retains role; outgoing MAJOR admin leaves immediately.
                membershipRepository.delete(membership);
                notifyRemovedAfterTurning18(group, userId, membership.getMembershipId());
                continue;
            }

            // Sole admin with eligible MINOR members remaining: start 48-hour transfer grace period (idempotent).
            Optional<AdminRoleTransfer> existing = transferRepository.findByGroupIdAndOutgoingAdminUserId(
                    group.getGroupId(), userId);
            if (existing.isPresent()) {
                continue;
            }

            AdminRoleTransfer transfer = new AdminRoleTransfer();
            transfer.setTransferId(UUID.randomUUID().toString());
            transfer.setGroupId(group.getGroupId());
            transfer.setOutgoingAdminUserId(userId);
            transfer.setStatus(AdminRoleTransfer.STATUS_PENDING);
            transfer.setCreatedAt(now);
            transfer.setDeadlineAt(now.plus(ADMIN_TRANSFER_GRACE_PERIOD));
            transferRepository.save(transfer);

            if (notificationPublisher != null) {
                String dedupKey = "GROUP_ADMIN_TRANSFER_REQUIRED:" + transfer.getTransferId() + ":" + userId;
                notificationPublisher.publishAfterCommit(new NotificationPayload(
                        userId,
                        userId,
                        NotificationType.GROUP_ROLE_CHANGED,
                        "Admin transfer required",
                        "You turned 18. Transfer admin role in " + group.getName()
                                + " to an eligible minor member within 48 hours.",
                        NotificationReferenceType.GROUP,
                        group.getGroupId(),
                        group.getGroupId(),
                        dedupKey));
            }
        }
    }

    /**
     * Manually transfers admin role from a MAJOR outgoing admin to a selected eligible MINOR member,
     * then removes the outgoing admin from the MINOR_ONLY group atomically.
     */
    @Transactional
    public AdminRoleTransfer completeAdminTransfer(
            String groupId, String outgoingAdminUserId, String targetMinorUserId) {
        Group group = groupRepository.findByIdForUpdate(groupId)
                .orElseThrow(() -> new GroupNotFoundException(groupId));

        if (group.getGroupType() != GroupType.MINOR_ONLY) {
            throw new GroupOperationForbiddenException("Age-transition admin transfer applies only to MINOR_ONLY groups.");
        }

        AdminRoleTransfer transfer = transferRepository
                .findByGroupIdAndOutgoingAdminUserId(groupId, outgoingAdminUserId)
                .orElseThrow(() -> new InvalidInvitationStateException("No pending admin transfer found."));

        if (!AdminRoleTransfer.STATUS_PENDING.equals(transfer.getStatus())) {
            throw new InvalidInvitationStateException("Admin transfer has already been resolved.");
        }

        Instant now = clock.instant();
        if (transfer.getDeadlineAt() == null || !transfer.getDeadlineAt().isAfter(now)) {
            throw new InvalidInvitationStateException("Admin transfer deadline has expired.");
        }

        if (outgoingAdminUserId.equals(targetMinorUserId)) {
            throw new GroupOperationForbiddenException("Cannot transfer admin role to yourself.");
        }

        GroupMembership target = membershipRepository.findByGroupIdAndUserId(groupId, targetMinorUserId)
                .orElseThrow(() -> new MemberNotFoundException(groupId, targetMinorUserId));

        if (!isEligibleMinorMember(target)) {
            throw new GroupOperationForbiddenException(
                    "Selected member is not an eligible MINOR member for this MINOR_ONLY group.");
        }

        target.setRole(GroupService.ROLE_OWNER);
        membershipRepository.save(target);

        membershipRepository.findByGroupIdAndUserId(groupId, outgoingAdminUserId)
                .ifPresent(membershipRepository::delete);

        transfer.setStatus(AdminRoleTransfer.STATUS_TRANSFERRED);
        transfer.setPromotedAdminUserId(targetMinorUserId);
        transfer.setResolvedAt(now);
        return transferRepository.save(transfer);
    }

    /**
     * Scheduled idempotent reconciliation that detects MINOR -> MAJOR transitions across all active
     * MINOR_ONLY groups without depending on login-time recalculation.
     */
    @Scheduled(fixedDelayString = "${circleup.groups.age-transition.reconcile-interval-ms:3600000}")
    @Transactional
    public int reconcileMinorOnlyGroups() {
        if (platformRuleClient == null || !platformRuleClient.isEnabled()) {
            return 0;
        }
        List<Group> minorGroups = groupRepository.findByGroupTypeAndStatus(
                GroupType.MINOR_ONLY, GroupService.STATUS_ACTIVE);
        java.util.Set<String> turnedMajorUserIds = new java.util.LinkedHashSet<>();
        for (Group group : minorGroups) {
            List<GroupMembership> members = membershipRepository.findByGroupId(group.getGroupId());
            for (GroupMembership member : members) {
                boolean isMajorNow = platformRuleClient.getUserEligibility(member.getUserId())
                        .map(GroupEligibilityPolicy::resolveAccountType)
                        .map(type -> type == AccountType.MAJOR)
                        .orElse(false);
                if (isMajorNow) {
                    turnedMajorUserIds.add(member.getUserId());
                }
            }
        }
        for (String userId : turnedMajorUserIds) {
            handleUserTurnedMajor(userId);
        }
        return turnedMajorUserIds.size();
    }

    /**
     * Scheduled idempotent sweep for expired 48-hour admin role transfers.
     * Randomly promotes an eligible MINOR member (never a MAJOR member) or deletes the group if none remain.
     */
    @Scheduled(fixedDelayString = "${circleup.groups.age-transition.check-interval-ms:300000}")
    @Transactional
    public int resolveExpiredTransfers() {
        Instant now = clock.instant();
        List<AdminRoleTransfer> expired = transferRepository.findByStatusAndDeadlineAtLessThanEqual(
                AdminRoleTransfer.STATUS_PENDING, now);

        int resolvedCount = 0;
        for (AdminRoleTransfer transfer : expired) {
            if (!AdminRoleTransfer.STATUS_PENDING.equals(transfer.getStatus())) {
                continue;
            }
            Optional<Group> groupOpt = groupRepository.findByIdForUpdate(transfer.getGroupId());
            if (groupOpt.isEmpty() || !GroupService.STATUS_ACTIVE.equals(groupOpt.get().getStatus())) {
                transfer.setStatus(AdminRoleTransfer.STATUS_CANCELLED);
                transfer.setResolvedAt(now);
                transferRepository.save(transfer);
                resolvedCount++;
                continue;
            }

            Group group = groupOpt.get();
            List<GroupMembership> allMembers = membershipRepository.findByGroupId(group.getGroupId());
            List<GroupMembership> eligibleMinors = allMembers.stream()
                    .filter(m -> !transfer.getOutgoingAdminUserId().equals(m.getUserId()))
                    .filter(this::isEligibleMinorMember)
                    .toList();

            if (eligibleMinors.isEmpty()) {
                safelyDeleteEmptyMinorOnlyGroup(group, allMembers, now);
                transfer.setStatus(AdminRoleTransfer.STATUS_GROUP_DELETED);
                transfer.setResolvedAt(now);
                transferRepository.save(transfer);
                resolvedCount++;
                continue;
            }

            GroupMembership promoted = eligibleMinors.get(secureRandom.nextInt(eligibleMinors.size()));
            promoted.setRole(GroupService.ROLE_OWNER);
            membershipRepository.save(promoted);

            allMembers.stream()
                    .filter(m -> transfer.getOutgoingAdminUserId().equals(m.getUserId()))
                    .findFirst()
                    .ifPresent(membershipRepository::delete);

            transfer.setStatus(AdminRoleTransfer.STATUS_AUTO_PROMOTED);
            transfer.setPromotedAdminUserId(promoted.getUserId());
            transfer.setResolvedAt(now);
            transferRepository.save(transfer);

            log.info("Auto-promoted MINOR member in group={} after 48h admin transfer deadline", group.getGroupId());
            resolvedCount++;
        }
        return resolvedCount;
    }

    private boolean isEligibleMinorMember(GroupMembership membership) {
        if (platformRuleClient == null || !platformRuleClient.isEnabled()) {
            return false;
        }
        return platformRuleClient.getUserEligibility(membership.getUserId())
                .map(GroupEligibilityPolicy::resolveAccountType)
                .map(type -> type == AccountType.MINOR)
                .orElse(false);
    }

    private void safelyDeleteEmptyMinorOnlyGroup(Group group, List<GroupMembership> allMembers, Instant now) {
        group.setStatus(GroupService.STATUS_ARCHIVED);
        group.setArchivedAt(now);
        group.setUpdatedAt(now);
        groupRepository.save(group);

        if (!allMembers.isEmpty()) {
            membershipRepository.deleteAll(allMembers);
        }

        List<Invitation> pendingInvites = invitationRepository.findByGroupIdAndStatus(
                group.getGroupId(), InvitationService.STATUS_PENDING);
        for (Invitation inv : pendingInvites) {
            inv.setStatus(InvitationService.STATUS_CANCELLED);
            inv.setUpdatedAt(now);
        }
        if (!pendingInvites.isEmpty()) {
            invitationRepository.saveAll(pendingInvites);
        }
    }

    private void notifyRemovedAfterTurning18(Group group, String userId, String membershipId) {
        if (notificationPublisher == null) {
            return;
        }
        String dedupKey = "GROUP_MINOR_TRANSITION_REMOVED:" + group.getGroupId() + ":" + userId + ":" + membershipId;
        notificationPublisher.publishAfterCommit(new NotificationPayload(
                userId,
                userId,
                NotificationType.GROUP_MEMBER_REMOVED,
                "Removed from minor-only group",
                "You were removed from " + group.getName() + " because your account transitioned to Major.",
                NotificationReferenceType.GROUP,
                group.getGroupId(),
                group.getGroupId(),
                dedupKey));
    }
}
