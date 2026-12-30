package com.circleup.group_service.service;

import com.circleup.group_service.client.PlatformRuleClient;
import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.Invitation;
import com.circleup.group_service.exception.InvalidInvitationStateException;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.repository.InvitationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.OptionalLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class GroupAgeRestrictionTest {

    @Mock
    private InvitationRepository invitationRepository;
    @Mock
    private GroupRepository groupRepository;
    @Mock
    private GroupMembershipRepository membershipRepository;
    @Mock
    private PlatformRuleClient ruleClient;

    private InvitationService invitationService;

    @BeforeEach
    void setUp() {
        invitationService = new InvitationService(
                invitationRepository,
                groupRepository,
                membershipRepository,
                null,
                null,
                ruleClient,
                Duration.ofDays(7),
                false,
                Clock.systemUTC(),
                null
        );
    }

    private void stubPendingInvitation(String groupId, String invId, String userId) {
        Group g = new Group();
        g.setGroupId(groupId);
        g.setName("Study Group");
        g.setStatus(GroupService.STATUS_ACTIVE);

        Invitation inv = new Invitation();
        inv.setInvitationId(invId);
        inv.setGroupId(groupId);
        inv.setInviteeUserId(userId);
        inv.setInvitedByUserId("owner-1");
        inv.setStatus(InvitationService.STATUS_PENDING);
        inv.setExpiresAt(Instant.now().plus(Duration.ofDays(1)));

        when(invitationRepository.findGroupIdById(invId)).thenReturn(Optional.of(groupId));
        when(groupRepository.findByIdForUpdate(groupId)).thenReturn(Optional.of(g));
        when(invitationRepository.findByIdForUpdate(invId)).thenReturn(Optional.of(inv));
        when(membershipRepository.existsByGroupIdAndUserId(groupId, userId)).thenReturn(false);
        when(ruleClient.isEnabled()).thenReturn(true);
        when(ruleClient.getOptionalLongRule("group.size.max", null, null)).thenReturn(OptionalLong.empty());
    }

    @Test
    void rejectsMissingDobWhenAgeRuleEnabled() {
        stubPendingInvitation("g1", "inv1", "u1");
        when(ruleClient.getOptionalLongRule("group.join.min_age", null, null)).thenReturn(OptionalLong.of(13));
        when(ruleClient.getOptionalLongRule("group.join.max_age", null, null)).thenReturn(OptionalLong.empty());
        when(ruleClient.getUserEligibility("u1"))
                .thenReturn(Optional.of(new PlatformRuleClient.UserEligibility("u1", false, null, false, null)));

        assertThatThrownBy(() -> invitationService.acceptInvitation("inv1", "u1"))
                .isInstanceOf(InvalidInvitationStateException.class)
                .hasMessageContaining("Date of birth is required");
    }

    @Test
    void acceptsMinorWithoutGuardianConsentWhenAgePolicyAllows() {
        stubPendingInvitation("g1", "inv2", "u2");
        when(ruleClient.getOptionalLongRule("group.join.min_age", null, null)).thenReturn(OptionalLong.of(13));
        when(ruleClient.getOptionalLongRule("group.join.max_age", null, null)).thenReturn(OptionalLong.empty());
        when(ruleClient.getUserEligibility("u2"))
                .thenReturn(Optional.of(new PlatformRuleClient.UserEligibility("u2", true, 16, true, "PENDING")));
        when(invitationRepository.save(any(Invitation.class))).thenAnswer(inv -> inv.getArgument(0));

        var result = invitationService.acceptInvitation("inv2", "u2");
        assertThat(result.status()).isEqualTo(InvitationService.STATUS_ACCEPTED);
    }

    @Test
    void rejectsUnderAgeUserEvenIfVerified() {
        stubPendingInvitation("g1", "inv3", "u3");
        when(ruleClient.getOptionalLongRule("group.join.min_age", null, null)).thenReturn(OptionalLong.of(18));
        when(ruleClient.getOptionalLongRule("group.join.max_age", null, null)).thenReturn(OptionalLong.empty());
        when(ruleClient.getUserEligibility("u3"))
                .thenReturn(Optional.of(new PlatformRuleClient.UserEligibility("u3", true, 16, true, "VERIFIED")));

        assertThatThrownBy(() -> invitationService.acceptInvitation("inv3", "u3"))
                .isInstanceOf(InvalidInvitationStateException.class)
                .hasMessageContaining("at least 18 years old");
    }

    @Test
    void acceptsMinorWithVerifiedConsentWhenAgePolicyAllows() {
        stubPendingInvitation("g1", "inv4", "u4");
        when(ruleClient.getOptionalLongRule("group.join.min_age", null, null)).thenReturn(OptionalLong.of(13));
        when(ruleClient.getOptionalLongRule("group.join.max_age", null, null)).thenReturn(OptionalLong.empty());
        when(ruleClient.getUserEligibility("u4"))
                .thenReturn(Optional.of(new PlatformRuleClient.UserEligibility("u4", true, 16, true, "VERIFIED")));
        when(invitationRepository.save(any(Invitation.class))).thenAnswer(inv -> inv.getArgument(0));

        var result = invitationService.acceptInvitation("inv4", "u4");
        assertThat(result.status()).isEqualTo(InvitationService.STATUS_ACCEPTED);
    }
}
