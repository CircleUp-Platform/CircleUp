package com.circleup.group_service.service;

import com.circleup.group_service.client.PlatformRuleClient;
import com.circleup.group_service.client.PlatformRuleClient.UserEligibility;
import com.circleup.group_service.dto.GroupCreateRequestDTO;
import com.circleup.group_service.dto.GroupResponseDTO;
import com.circleup.group_service.dto.InvitationCreateRequestDTO;
import com.circleup.group_service.entity.AccountType;
import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.entity.GroupType;
import com.circleup.group_service.entity.Invitation;
import com.circleup.group_service.exception.GroupOperationForbiddenException;
import com.circleup.group_service.exception.InvalidInvitationStateException;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.repository.InvitationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class GroupEligibilityAndCapacityTest {

    private static final Instant NOW = Instant.parse("2026-12-30T10:00:00Z");

    private GroupRepository groupRepo;
    private GroupMembershipRepository memberRepo;
    private InvitationRepository inviteRepo;
    private PlatformRuleClient ruleClient;
    private GroupService groupService;
    private InvitationService invitationService;

    @BeforeEach
    void setUp() {
        groupRepo = mock(GroupRepository.class);
        memberRepo = mock(GroupMembershipRepository.class);
        inviteRepo = mock(InvitationRepository.class);
        ruleClient = mock(PlatformRuleClient.class);

        when(ruleClient.isEnabled()).thenReturn(true);
        when(ruleClient.getOptionalLongRule(any(), any(), any())).thenReturn(OptionalLong.empty());
        when(groupRepo.save(any(Group.class))).thenAnswer(inv -> inv.getArgument(0));
        when(memberRepo.save(any(GroupMembership.class))).thenAnswer(inv -> inv.getArgument(0));
        when(inviteRepo.save(any(Invitation.class))).thenAnswer(inv -> inv.getArgument(0));

        groupService = new GroupService(groupRepo, memberRepo, inviteRepo, null, ruleClient);
        invitationService = new InvitationService(
                inviteRepo, groupRepo, memberRepo, null, null, ruleClient,
                Duration.ofDays(7), false, false, Clock.fixed(NOW, ZoneOffset.UTC), null);
    }

    private void stubAge(String userId, int ageYears) {
        when(ruleClient.getUserEligibility(userId)).thenReturn(Optional.of(
                new UserEligibility(userId, true, ageYears, ageYears < 18, null)));
    }

    @Test
    void enforcesGroupCreationPermissionsForMajorAndMinor() {
        stubAge("major-1", 21);
        stubAge("minor-1", 16);

        assertEquals(GroupType.MAJOR_ONLY,
                groupService.createGroup(new GroupCreateRequestDTO("M", null, null, GroupType.MAJOR_ONLY), "major-1").groupType());
        assertEquals(GroupType.COMMON,
                groupService.createGroup(new GroupCreateRequestDTO("C1", null, null, GroupType.COMMON), "major-1").groupType());
        assertThrows(GroupOperationForbiddenException.class,
                () -> groupService.createGroup(new GroupCreateRequestDTO("Bad", null, null, GroupType.MINOR_ONLY), "major-1"));

        assertEquals(GroupType.MINOR_ONLY,
                groupService.createGroup(new GroupCreateRequestDTO("Min", null, null, GroupType.MINOR_ONLY), "minor-1").groupType());
        assertEquals(GroupType.COMMON,
                groupService.createGroup(new GroupCreateRequestDTO("C2", null, null, GroupType.COMMON), "minor-1").groupType());
        assertThrows(GroupOperationForbiddenException.class,
                () -> groupService.createGroup(new GroupCreateRequestDTO("Bad2", null, null, GroupType.MAJOR_ONLY), "minor-1"));
    }

    @Test
    void verifiesPolicyMatrix() {
        assertTrue(GroupEligibilityPolicy.canCreate(AccountType.MAJOR, GroupType.MAJOR_ONLY));
        assertTrue(GroupEligibilityPolicy.canCreate(AccountType.MAJOR, GroupType.COMMON));
        assertFalse(GroupEligibilityPolicy.canCreate(AccountType.MAJOR, GroupType.MINOR_ONLY));
        assertTrue(GroupEligibilityPolicy.canCreate(AccountType.MINOR, GroupType.MINOR_ONLY));
        assertTrue(GroupEligibilityPolicy.canCreate(AccountType.MINOR, GroupType.COMMON));
        assertFalse(GroupEligibilityPolicy.canCreate(AccountType.MINOR, GroupType.MAJOR_ONLY));

        assertTrue(GroupEligibilityPolicy.canJoin(AccountType.MAJOR, GroupType.MAJOR_ONLY));
        assertFalse(GroupEligibilityPolicy.canJoin(AccountType.MINOR, GroupType.MAJOR_ONLY));
        assertTrue(GroupEligibilityPolicy.canJoin(AccountType.MINOR, GroupType.MINOR_ONLY));
        assertFalse(GroupEligibilityPolicy.canJoin(AccountType.MAJOR, GroupType.MINOR_ONLY));
        assertTrue(GroupEligibilityPolicy.canJoin(AccountType.MAJOR, GroupType.COMMON));
        assertTrue(GroupEligibilityPolicy.canJoin(AccountType.MINOR, GroupType.COMMON));
    }

    @Test
    void enforcesEightMemberCapacityAndEligibilityOnInviteAndAccept() {
        Group minorGroup = new Group();
        minorGroup.setGroupId("g-minor");
        minorGroup.setName("Teen Club");
        minorGroup.setStatus(GroupService.STATUS_ACTIVE);
        minorGroup.setGroupType(GroupType.MINOR_ONLY);

        GroupMembership owner = new GroupMembership();
        owner.setMembershipId("m-1");
        owner.setGroupId("g-minor");
        owner.setUserId("minor-owner");
        owner.setRole(GroupService.ROLE_OWNER);

        when(groupRepo.findByIdForUpdate("g-minor")).thenReturn(Optional.of(minorGroup));
        when(memberRepo.findByGroupIdAndUserId("g-minor", "minor-owner")).thenReturn(Optional.of(owner));
        when(memberRepo.findByGroupIdAndUserId("g-minor", "non-admin")).thenReturn(Optional.empty());
        when(inviteRepo.findByGroupIdAndInviteeUserIdAndStatus(any(), any(), any())).thenReturn(Optional.empty());

        stubAge("major-user", 20);
        stubAge("minor-user", 15);

        // Non-admin cannot invite
        assertThrows(GroupOperationForbiddenException.class,
                () -> invitationService.createInvitation("g-minor", new InvitationCreateRequestDTO("minor-user"), "non-admin"));

        // MAJOR cannot be invited into MINOR_ONLY
        when(memberRepo.countByGroupId("g-minor")).thenReturn(3L);
        assertThrows(GroupOperationForbiddenException.class,
                () -> invitationService.createInvitation("g-minor", new InvitationCreateRequestDTO("major-user"), "minor-owner"));

        // Hard 8-member limit blocks 9th invite
        when(memberRepo.countByGroupId("g-minor")).thenReturn(8L);
        assertThrows(InvalidInvitationStateException.class,
                () -> invitationService.createInvitation("g-minor", new InvitationCreateRequestDTO("minor-user"), "minor-owner"));

        // Hard 8-member limit blocks acceptance under lock even if invite existed
        Invitation pending = new Invitation();
        pending.setInvitationId("inv-1");
        pending.setGroupId("g-minor");
        pending.setInviteeUserId("minor-user");
        pending.setInvitedByUserId("minor-owner");
        pending.setStatus(InvitationService.STATUS_PENDING);
        pending.setExpiresAt(NOW.plus(Duration.ofDays(1)));
        when(inviteRepo.findGroupIdById("inv-1")).thenReturn(Optional.of("g-minor"));
        when(inviteRepo.findByIdForUpdate("inv-1")).thenReturn(Optional.of(pending));
        when(memberRepo.existsByGroupIdAndUserId("g-minor", "minor-user")).thenReturn(false);

        assertThrows(InvalidInvitationStateException.class,
                () -> invitationService.acceptInvitation("inv-1", "minor-user"));
    }

    @Test
    void allowsCreatorToBeAdminAndPromoteMultipleAdmins() {
        stubAge("major-1", 25);
        GroupResponseDTO created = groupService.createGroup(
                new GroupCreateRequestDTO("Trip", "Goa", null, GroupType.MAJOR_ONLY), "major-1");
        assertEquals(GroupService.ROLE_OWNER, created.members().get(0).role());

        Group group = new Group();
        group.setGroupId(created.groupId());
        group.setName("Trip");
        group.setStatus(GroupService.STATUS_ACTIVE);
        group.setGroupType(GroupType.MAJOR_ONLY);

        GroupMembership owner = new GroupMembership();
        owner.setMembershipId(UUID.randomUUID().toString());
        owner.setGroupId(created.groupId());
        owner.setUserId("major-1");
        owner.setRole(GroupService.ROLE_OWNER);

        GroupMembership member = new GroupMembership();
        member.setMembershipId(UUID.randomUUID().toString());
        member.setGroupId(created.groupId());
        member.setUserId("major-2");
        member.setRole(GroupService.ROLE_MEMBER);

        when(groupRepo.findByIdForUpdate(created.groupId())).thenReturn(Optional.of(group));
        when(memberRepo.findByGroupIdAndUserId(created.groupId(), "major-1")).thenReturn(Optional.of(owner));
        when(memberRepo.findByGroupIdAndUserId(created.groupId(), "major-2")).thenReturn(Optional.of(member));

        var promoted = groupService.updateMemberRole(created.groupId(), "major-2", GroupService.ROLE_OWNER, "major-1");
        assertEquals(GroupService.ROLE_OWNER, promoted.role());
    }
}
