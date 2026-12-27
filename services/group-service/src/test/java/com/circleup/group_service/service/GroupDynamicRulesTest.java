package com.circleup.group_service.service;

import com.circleup.group_service.client.PlatformRuleClient;
import com.circleup.group_service.exception.GroupOperationForbiddenException;
import com.circleup.group_service.exception.InvalidInvitationStateException;
import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.entity.Invitation;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.repository.InvitationRepository;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.OptionalLong;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class GroupDynamicRulesTest {

    @Test
    void acceptInvitationRejectsWhenMaxGroupSizeReached() {
        InvitationRepository invRepo = mock(InvitationRepository.class);
        GroupRepository grpRepo = mock(GroupRepository.class);
        GroupMembershipRepository memRepo = mock(GroupMembershipRepository.class);
        PlatformRuleClient rules = mock(PlatformRuleClient.class);

        Instant now = Instant.parse("2026-12-27T12:00:00Z");
        Group group = new Group();
        group.setGroupId("g-1");
        group.setStatus(GroupService.STATUS_ACTIVE);

        Invitation inv = new Invitation();
        inv.setInvitationId("inv-1");
        inv.setGroupId("g-1");
        inv.setInviteeUserId("u-2");
        inv.setStatus(InvitationService.STATUS_PENDING);
        inv.setExpiresAt(now.plus(Duration.ofDays(1)));

        when(invRepo.findGroupIdById("inv-1")).thenReturn(Optional.of("g-1"));
        when(invRepo.findByIdForUpdate("inv-1")).thenReturn(Optional.of(inv));
        when(grpRepo.findByIdForUpdate("g-1")).thenReturn(Optional.of(group));
        when(memRepo.existsByGroupIdAndUserId("g-1", "u-2")).thenReturn(false);
        when(memRepo.countByGroupId("g-1")).thenReturn(5L);
        when(rules.isEnabled()).thenReturn(true);
        when(rules.getOptionalLongRule("group.size.max", null, null)).thenReturn(OptionalLong.of(5L));

        InvitationService service = new InvitationService(
                invRepo, grpRepo, memRepo, null, null, rules, Duration.ofDays(7), false, Clock.fixed(now, ZoneOffset.UTC), null
        );

        assertThatThrownBy(() -> service.acceptInvitation("inv-1", "u-2"))
                .isInstanceOf(InvalidInvitationStateException.class)
                .hasMessageContaining("maximum allowed size");
    }

    @Test
    void acceptInvitationFailsClosedWhenRuleServiceUnavailable() {
        InvitationRepository invRepo = mock(InvitationRepository.class);
        GroupRepository grpRepo = mock(GroupRepository.class);
        GroupMembershipRepository memRepo = mock(GroupMembershipRepository.class);
        PlatformRuleClient rules = mock(PlatformRuleClient.class);

        Instant now = Instant.parse("2026-12-27T12:00:00Z");
        Group group = new Group();
        group.setGroupId("g-1");
        group.setStatus(GroupService.STATUS_ACTIVE);

        Invitation inv = new Invitation();
        inv.setInvitationId("inv-1");
        inv.setGroupId("g-1");
        inv.setInviteeUserId("u-2");
        inv.setStatus(InvitationService.STATUS_PENDING);
        inv.setExpiresAt(now.plus(Duration.ofDays(1)));

        when(invRepo.findGroupIdById("inv-1")).thenReturn(Optional.of("g-1"));
        when(invRepo.findByIdForUpdate("inv-1")).thenReturn(Optional.of(inv));
        when(grpRepo.findByIdForUpdate("g-1")).thenReturn(Optional.of(group));
        when(memRepo.existsByGroupIdAndUserId("g-1", "u-2")).thenReturn(false);
        when(rules.isEnabled()).thenReturn(true);
        when(rules.getOptionalLongRule("group.size.max", null, null))
                .thenThrow(new ResponseStatusException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, "down"));

        InvitationService service = new InvitationService(
                invRepo, grpRepo, memRepo, null, null, rules, Duration.ofDays(7), false, Clock.fixed(now, ZoneOffset.UTC), null
        );

        assertThatThrownBy(() -> service.acceptInvitation("inv-1", "u-2"))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void leaveGroupRejectsWhenMinimumGroupSizeWouldBeViolated() {
        GroupRepository grpRepo = mock(GroupRepository.class);
        GroupMembershipRepository memRepo = mock(GroupMembershipRepository.class);
        InvitationRepository invRepo = mock(InvitationRepository.class);
        PlatformRuleClient rules = mock(PlatformRuleClient.class);

        Group group = new Group();
        group.setGroupId("g-1");
        group.setStatus(GroupService.STATUS_ACTIVE);

        GroupMembership member = new GroupMembership();
        member.setGroupId("g-1");
        member.setUserId("u-2");
        member.setRole(GroupService.ROLE_MEMBER);

        when(grpRepo.findByIdForUpdate("g-1")).thenReturn(Optional.of(group));
        when(memRepo.findByGroupIdAndUserId("g-1", "u-2")).thenReturn(Optional.of(member));
        when(memRepo.countByGroupId("g-1")).thenReturn(2L);
        when(rules.isEnabled()).thenReturn(true);
        when(rules.getOptionalLongRule("group.size.min", null, null)).thenReturn(OptionalLong.of(2L));

        GroupService service = new GroupService(grpRepo, memRepo, invRepo, null, rules);

        assertThatThrownBy(() -> service.leaveGroup("g-1", "u-2"))
                .isInstanceOf(GroupOperationForbiddenException.class)
                .hasMessageContaining("minimum allowed size");
    }
}
