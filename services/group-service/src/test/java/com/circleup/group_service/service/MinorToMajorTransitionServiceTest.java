package com.circleup.group_service.service;

import com.circleup.group_service.client.NotificationEventPublisher;
import com.circleup.group_service.client.PlatformRuleClient;
import com.circleup.group_service.client.PlatformRuleClient.UserEligibility;
import com.circleup.group_service.entity.AdminRoleTransfer;
import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.entity.GroupType;
import com.circleup.group_service.exception.GroupOperationForbiddenException;
import com.circleup.group_service.exception.InvalidInvitationStateException;
import com.circleup.group_service.repository.AdminRoleTransferRepository;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.repository.InvitationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MinorToMajorTransitionServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-30T10:00:00Z");

    private GroupRepository groupRepo;
    private GroupMembershipRepository memberRepo;
    private InvitationRepository inviteRepo;
    private AdminRoleTransferRepository transferRepo;
    private PlatformRuleClient ruleClient;
    private NotificationEventPublisher notifications;
    private MinorToMajorTransitionService service;

    @BeforeEach
    void setUp() {
        groupRepo = mock(GroupRepository.class);
        memberRepo = mock(GroupMembershipRepository.class);
        inviteRepo = mock(InvitationRepository.class);
        transferRepo = mock(AdminRoleTransferRepository.class);
        ruleClient = mock(PlatformRuleClient.class);
        notifications = mock(NotificationEventPublisher.class);

        when(ruleClient.isEnabled()).thenReturn(true);
        when(groupRepo.save(any(Group.class))).thenAnswer(inv -> inv.getArgument(0));
        when(memberRepo.save(any(GroupMembership.class))).thenAnswer(inv -> inv.getArgument(0));
        when(transferRepo.save(any(AdminRoleTransfer.class))).thenAnswer(inv -> inv.getArgument(0));
        when(inviteRepo.findByGroupIdAndStatus(any(), any())).thenReturn(List.of());

        service = new MinorToMajorTransitionService(
                groupRepo, memberRepo, inviteRepo, transferRepo, ruleClient, notifications,
                Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private Group group(String id, GroupType type) {
        Group g = new Group();
        g.setGroupId(id);
        g.setName("Group " + id);
        g.setStatus(GroupService.STATUS_ACTIVE);
        g.setGroupType(type);
        return g;
    }

    private GroupMembership member(String groupId, String userId, String role) {
        GroupMembership m = new GroupMembership();
        m.setMembershipId(groupId + "-" + userId);
        m.setGroupId(groupId);
        m.setUserId(userId);
        m.setRole(role);
        return m;
    }

    private void stubAge(String userId, int ageYears) {
        when(ruleClient.getUserEligibility(userId)).thenReturn(Optional.of(
                new UserEligibility(userId, true, ageYears, ageYears < 18, null)));
    }

    @Test
    void removesMemberFromMinorOnlyAndKeepsInCommon() {
        Group minorGroup = group("g-minor", GroupType.MINOR_ONLY);
        Group commonGroup = group("g-common", GroupType.COMMON);
        GroupMembership mMinor = member("g-minor", "u1", GroupService.ROLE_MEMBER);
        GroupMembership mCommon = member("g-common", "u1", GroupService.ROLE_MEMBER);

        when(memberRepo.findByUserId("u1")).thenReturn(List.of(mMinor, mCommon));
        when(groupRepo.findByIdForUpdate("g-minor")).thenReturn(Optional.of(minorGroup));
        when(groupRepo.findByIdForUpdate("g-common")).thenReturn(Optional.of(commonGroup));

        service.handleUserTurnedMajor("u1");

        verify(memberRepo).delete(mMinor);
        verify(memberRepo, never()).delete(mCommon);
    }

    @Test
    void soleMinorAdminStarts48HourTransferAndAutoPromotesOnlyMinorAfterDeadline() {
        Group g = group("g-minor", GroupType.MINOR_ONLY);
        GroupMembership outgoing = member("g-minor", "admin-turned-18", GroupService.ROLE_OWNER);
        GroupMembership eligibleMinor = member("g-minor", "minor-2", GroupService.ROLE_MEMBER);
        GroupMembership otherMajor = member("g-minor", "major-other", GroupService.ROLE_MEMBER);

        stubAge("admin-turned-18", 18);
        stubAge("minor-2", 16);
        stubAge("major-other", 19);

        when(memberRepo.findByUserId("admin-turned-18")).thenReturn(List.of(outgoing));
        when(groupRepo.findByIdForUpdate("g-minor")).thenReturn(Optional.of(g));
        when(memberRepo.findByGroupId("g-minor")).thenReturn(List.of(outgoing, eligibleMinor, otherMajor));
        when(transferRepo.findByGroupIdAndOutgoingAdminUserId("g-minor", "admin-turned-18"))
                .thenReturn(Optional.empty());

        service.handleUserTurnedMajor("admin-turned-18");

        ArgumentCaptor<AdminRoleTransfer> captor = ArgumentCaptor.forClass(AdminRoleTransfer.class);
        verify(transferRepo).save(captor.capture());
        AdminRoleTransfer pending = captor.getValue();
        assertEquals(AdminRoleTransfer.STATUS_PENDING, pending.getStatus());
        assertEquals(NOW.plus(Duration.ofHours(48)), pending.getDeadlineAt());
        verify(notifications).publishAfterCommit(any());

        // After 48h, auto-promote selects ONLY eligibleMinor (never major-other)
        when(transferRepo.findByStatusAndDeadlineAtLessThanEqual(AdminRoleTransfer.STATUS_PENDING, NOW))
                .thenReturn(List.of(pending));
        int count = service.resolveExpiredTransfers();
        assertEquals(1, count);
        assertEquals(AdminRoleTransfer.STATUS_AUTO_PROMOTED, pending.getStatus());
        assertEquals("minor-2", pending.getPromotedAdminUserId());
        assertEquals(GroupService.ROLE_OWNER, eligibleMinor.getRole());
        verify(memberRepo).delete(outgoing);
    }

    @Test
    void deletesMinorOnlyGroupWhenAllMembersBecomeMajor() {
        Group g = group("g-minor", GroupType.MINOR_ONLY);
        GroupMembership outgoing = member("g-minor", "admin-18", GroupService.ROLE_OWNER);
        GroupMembership otherMajor = member("g-minor", "m-19", GroupService.ROLE_MEMBER);

        stubAge("admin-18", 18);
        stubAge("m-19", 19);

        when(memberRepo.findByUserId("admin-18")).thenReturn(List.of(outgoing));
        when(groupRepo.findByIdForUpdate("g-minor")).thenReturn(Optional.of(g));
        when(memberRepo.findByGroupId("g-minor")).thenReturn(List.of(outgoing, otherMajor));

        service.handleUserTurnedMajor("admin-18");

        assertEquals(GroupService.STATUS_ARCHIVED, g.getStatus());
        verify(memberRepo).deleteAll(List.of(outgoing, otherMajor));
    }

    @Test
    void multipleAdminsAllowsOtherMinorAdminToRetainRole() {
        Group g = group("g-minor", GroupType.MINOR_ONLY);
        GroupMembership outgoing = member("g-minor", "admin-18", GroupService.ROLE_OWNER);
        GroupMembership remainingAdmin = member("g-minor", "minor-admin", GroupService.ROLE_OWNER);

        stubAge("admin-18", 18);
        stubAge("minor-admin", 16);

        when(memberRepo.findByUserId("admin-18")).thenReturn(List.of(outgoing));
        when(groupRepo.findByIdForUpdate("g-minor")).thenReturn(Optional.of(g));
        when(memberRepo.findByGroupId("g-minor")).thenReturn(List.of(outgoing, remainingAdmin));

        service.handleUserTurnedMajor("admin-18");

        verify(memberRepo).delete(outgoing);
        verify(memberRepo, never()).delete(remainingAdmin);
        verify(transferRepo, never()).save(any());
        assertEquals(GroupService.STATUS_ACTIVE, g.getStatus());
    }

    @Test
    void manualTransferRejectsMajorTargetAndPromotesMinorTarget() {
        Group g = group("g-minor", GroupType.MINOR_ONLY);
        GroupMembership outgoing = member("g-minor", "admin-18", GroupService.ROLE_OWNER);
        GroupMembership targetMajor = member("g-minor", "major-2", GroupService.ROLE_MEMBER);
        GroupMembership targetMinor = member("g-minor", "minor-2", GroupService.ROLE_MEMBER);

        AdminRoleTransfer pending = new AdminRoleTransfer();
        pending.setTransferId("t-1");
        pending.setGroupId("g-minor");
        pending.setOutgoingAdminUserId("admin-18");
        pending.setStatus(AdminRoleTransfer.STATUS_PENDING);
        pending.setDeadlineAt(NOW.plus(Duration.ofHours(24)));

        stubAge("major-2", 20);
        stubAge("minor-2", 15);

        when(groupRepo.findByIdForUpdate("g-minor")).thenReturn(Optional.of(g));
        when(transferRepo.findByGroupIdAndOutgoingAdminUserId("g-minor", "admin-18"))
                .thenReturn(Optional.of(pending));
        when(memberRepo.findByGroupIdAndUserId("g-minor", "major-2")).thenReturn(Optional.of(targetMajor));
        when(memberRepo.findByGroupIdAndUserId("g-minor", "minor-2")).thenReturn(Optional.of(targetMinor));
        when(memberRepo.findByGroupIdAndUserId("g-minor", "admin-18")).thenReturn(Optional.of(outgoing));

        assertThrows(GroupOperationForbiddenException.class,
                () -> service.completeAdminTransfer("g-minor", "admin-18", "major-2"));

        AdminRoleTransfer resolved = service.completeAdminTransfer("g-minor", "admin-18", "minor-2");
        assertEquals(AdminRoleTransfer.STATUS_TRANSFERRED, resolved.getStatus());
        assertEquals("minor-2", resolved.getPromotedAdminUserId());
        assertTrue(GroupService.ROLE_OWNER.equals(targetMinor.getRole()));
        verify(memberRepo).delete(outgoing);
    }

    @Test
    void manualTransferRejectsExpiredDeadline() {
        Group g = group("g-minor", GroupType.MINOR_ONLY);
        AdminRoleTransfer expired = new AdminRoleTransfer();
        expired.setTransferId("t-exp");
        expired.setGroupId("g-minor");
        expired.setOutgoingAdminUserId("admin-18");
        expired.setStatus(AdminRoleTransfer.STATUS_PENDING);
        expired.setDeadlineAt(NOW.minusSeconds(1));

        when(groupRepo.findByIdForUpdate("g-minor")).thenReturn(Optional.of(g));
        when(transferRepo.findByGroupIdAndOutgoingAdminUserId("g-minor", "admin-18"))
                .thenReturn(Optional.of(expired));

        assertThrows(InvalidInvitationStateException.class,
                () -> service.completeAdminTransfer("g-minor", "admin-18", "minor-2"));
    }

    @Test
    void reconcileMinorOnlyGroupsDetectsAndTriggersTransitionWithoutLogin() {
        Group g = group("g-minor", GroupType.MINOR_ONLY);
        GroupMembership turned18 = member("g-minor", "u-18", GroupService.ROLE_MEMBER);
        GroupMembership stillMinor = member("g-minor", "u-16", GroupService.ROLE_OWNER);

        stubAge("u-18", 18);
        stubAge("u-16", 16);

        when(groupRepo.findByGroupTypeAndStatus(GroupType.MINOR_ONLY, GroupService.STATUS_ACTIVE))
                .thenReturn(List.of(g));
        when(memberRepo.findByGroupId("g-minor")).thenReturn(List.of(turned18, stillMinor));
        when(memberRepo.findByUserId("u-18")).thenReturn(List.of(turned18));
        when(groupRepo.findByIdForUpdate("g-minor")).thenReturn(Optional.of(g));

        int detected = service.reconcileMinorOnlyGroups();
        assertEquals(1, detected);
        verify(memberRepo).delete(turned18);
        verify(memberRepo, never()).delete(stillMinor);
    }
}
