package com.circleup.group_service.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.circleup.group_service.client.NotificationEventPublisher;
import com.circleup.group_service.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.group_service.dto.InvitationCreateRequestDTO;
import com.circleup.group_service.dto.InvitationResponseDTO;
import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.entity.Invitation;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.repository.InvitationRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class GroupNotificationEventsTest {

    private GroupRepository groupRepository;
    private GroupMembershipRepository membershipRepository;
    private InvitationRepository invitationRepository;
    private NotificationEventPublisher notificationPublisher;
    private GroupService groupService;
    private InvitationService invitationService;

    private final Instant fixedNow = Instant.parse("2026-12-26T16:45:00Z");

    @BeforeEach
    void setUp() {
        groupRepository = mock(GroupRepository.class);
        membershipRepository = mock(GroupMembershipRepository.class);
        invitationRepository = mock(InvitationRepository.class);
        notificationPublisher = mock(NotificationEventPublisher.class);

        groupService = new GroupService(groupRepository, membershipRepository, invitationRepository, notificationPublisher);
        invitationService = new InvitationService(
                invitationRepository,
                groupRepository,
                membershipRepository,
                null,
                notificationPublisher,
                Duration.ofDays(7),
                false,
                Clock.fixed(fixedNow, ZoneOffset.UTC),
                null
        );
    }

    @Test
    void createInvitationPublishesGroupInvitationToInviteeOnly() {
        String groupId = UUID.randomUUID().toString();
        String ownerId = UUID.randomUUID().toString();
        String inviteeId = UUID.randomUUID().toString();

        when(groupRepository.findByIdForUpdate(groupId)).thenReturn(Optional.of(activeGroup(groupId, "Trip")));
        when(membershipRepository.findByGroupIdAndUserId(groupId, ownerId))
                .thenReturn(Optional.of(membership("m-owner", groupId, ownerId, GroupService.ROLE_OWNER)));
        when(membershipRepository.findByGroupIdAndUserId(groupId, inviteeId)).thenReturn(Optional.empty());
        when(invitationRepository.findByGroupIdAndInviteeUserIdAndStatus(groupId, inviteeId, InvitationService.STATUS_PENDING))
                .thenReturn(Optional.empty());
        when(invitationRepository.save(any(Invitation.class))).thenAnswer(inv -> inv.getArgument(0));

        InvitationResponseDTO created = invitationService.createInvitation(
                groupId, new InvitationCreateRequestDTO(inviteeId), ownerId);

        ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(notificationPublisher, times(1)).publish(captor.capture());
        NotificationPayload payload = captor.getValue();
        assertThat(payload.type()).isEqualTo(NotificationType.GROUP_INVITATION);
        assertThat(payload.recipientUserId()).isEqualTo(inviteeId);
        assertThat(payload.actorUserId()).isEqualTo(ownerId);
        assertThat(payload.referenceType()).isEqualTo(NotificationReferenceType.INVITATION);
        assertThat(payload.referenceId()).isEqualTo(created.invitationId());
        assertThat(payload.groupId()).isEqualTo(groupId);
        assertThat(payload.dedupKey()).isEqualTo("GROUP_INVITATION:" + created.invitationId() + ":" + inviteeId);
    }

    @Test
    void acceptInvitationPublishesMemberAddedWithMatchingActorForSelfExclusion() {
        String groupId = UUID.randomUUID().toString();
        String invitationId = UUID.randomUUID().toString();
        String inviteeId = UUID.randomUUID().toString();

        Invitation invitation = new Invitation();
        invitation.setInvitationId(invitationId);
        invitation.setGroupId(groupId);
        invitation.setInviteeUserId(inviteeId);
        invitation.setInvitedByUserId(UUID.randomUUID().toString());
        invitation.setStatus(InvitationService.STATUS_PENDING);
        invitation.setExpiresAt(fixedNow.plus(Duration.ofDays(1)));

        when(invitationRepository.findGroupIdById(invitationId)).thenReturn(Optional.of(groupId));
        when(groupRepository.findByIdForUpdate(groupId)).thenReturn(Optional.of(activeGroup(groupId, "Trip")));
        when(invitationRepository.findByIdForUpdate(invitationId)).thenReturn(Optional.of(invitation));
        when(membershipRepository.existsByGroupIdAndUserId(groupId, inviteeId)).thenReturn(false);
        when(invitationRepository.save(any(Invitation.class))).thenAnswer(inv -> inv.getArgument(0));

        invitationService.acceptInvitation(invitationId, inviteeId);

        ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(notificationPublisher, times(1)).publishAfterCommit(captor.capture());
        NotificationPayload payload = captor.getValue();
        assertThat(payload.type()).isEqualTo(NotificationType.GROUP_MEMBER_ADDED);
        assertThat(payload.recipientUserId()).isEqualTo(inviteeId);
        assertThat(payload.actorUserId()).isEqualTo(inviteeId);
        assertThat(payload.dedupKey()).isEqualTo("GROUP_MEMBER_ADDED:" + invitationId + ":" + inviteeId);
    }

    @Test
    void removeMemberPublishesDeterministicMembershipScopedNotification() {
        String groupId = UUID.randomUUID().toString();
        String ownerId = UUID.randomUUID().toString();
        String targetId = UUID.randomUUID().toString();
        String membershipId = UUID.randomUUID().toString();

        when(groupRepository.findByIdForUpdate(groupId)).thenReturn(Optional.of(activeGroup(groupId, "Trip")));
        when(membershipRepository.findByGroupIdAndUserId(groupId, ownerId))
                .thenReturn(Optional.of(membership("m-owner", groupId, ownerId, GroupService.ROLE_OWNER)));
        when(membershipRepository.findByGroupIdAndUserId(groupId, targetId))
                .thenReturn(Optional.of(membership(membershipId, groupId, targetId, GroupService.ROLE_MEMBER)));

        groupService.removeMember(groupId, targetId, ownerId);

        ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(notificationPublisher, times(1)).publishAfterCommit(captor.capture());
        NotificationPayload payload = captor.getValue();
        assertThat(payload.type()).isEqualTo(NotificationType.GROUP_MEMBER_REMOVED);
        assertThat(payload.recipientUserId()).isEqualTo(targetId);
        assertThat(payload.actorUserId()).isEqualTo(ownerId);
        assertThat(payload.referenceType()).isEqualTo(NotificationReferenceType.GROUP);
        assertThat(payload.referenceId()).isEqualTo(groupId);
        assertThat(payload.dedupKey()).isEqualTo("GROUP_MEMBER_REMOVED:" + groupId + ":" + targetId + ":" + membershipId);
    }

    @Test
    void updateMemberRolePublishesNotificationWhenRoleChangesAndSkipsNoOp() {
        String groupId = UUID.randomUUID().toString();
        String ownerId = UUID.randomUUID().toString();
        String targetId = UUID.randomUUID().toString();

        when(groupRepository.findByIdForUpdate(groupId)).thenReturn(Optional.of(activeGroup(groupId, "Trip")));
        when(membershipRepository.findByGroupIdAndUserId(groupId, ownerId))
                .thenReturn(Optional.of(membership("m-owner", groupId, ownerId, GroupService.ROLE_OWNER)));
        when(membershipRepository.findByGroupIdAndUserId(groupId, targetId))
                .thenReturn(Optional.of(membership("m-target", groupId, targetId, GroupService.ROLE_MEMBER)));
        when(membershipRepository.save(any(GroupMembership.class))).thenAnswer(inv -> inv.getArgument(0));

        // No-op: MEMBER -> MEMBER
        groupService.updateMemberRole(groupId, targetId, GroupService.ROLE_MEMBER, ownerId);
        verifyNoInteractions(notificationPublisher);

        // Actual change: MEMBER -> OWNER
        groupService.updateMemberRole(groupId, targetId, GroupService.ROLE_OWNER, ownerId);
        ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(notificationPublisher, times(1)).publishAfterCommit(captor.capture());
        NotificationPayload payload = captor.getValue();
        assertThat(payload.type()).isEqualTo(NotificationType.GROUP_ROLE_CHANGED);
        assertThat(payload.recipientUserId()).isEqualTo(targetId);
        assertThat(payload.actorUserId()).isEqualTo(ownerId);
        assertThat(payload.referenceType()).isEqualTo(NotificationReferenceType.GROUP);
        assertThat(payload.referenceId()).isEqualTo(groupId);
        assertThat(payload.dedupKey())
                .matches("^GROUP_ROLE_CHANGED:" + groupId + ":" + targetId + ":OWNER:\\d{13}$");
    }

    @Test
    void distinctRoleChangesProduceDistinctEpochMilliDedupKeys() throws Exception {
        String groupId = UUID.randomUUID().toString();
        String ownerId = UUID.randomUUID().toString();
        String targetId = UUID.randomUUID().toString();

        when(groupRepository.findByIdForUpdate(groupId)).thenReturn(Optional.of(activeGroup(groupId, "Trip")));
        when(membershipRepository.findByGroupIdAndUserId(groupId, ownerId))
                .thenReturn(Optional.of(membership("m-owner", groupId, ownerId, GroupService.ROLE_OWNER)));
        GroupMembership target = membership("m-target", groupId, targetId, GroupService.ROLE_MEMBER);
        when(membershipRepository.findByGroupIdAndUserId(groupId, targetId)).thenReturn(Optional.of(target));
        when(membershipRepository.countByGroupIdAndRole(groupId, GroupService.ROLE_OWNER)).thenReturn(2L);
        when(membershipRepository.save(any(GroupMembership.class))).thenAnswer(inv -> inv.getArgument(0));

        groupService.updateMemberRole(groupId, targetId, GroupService.ROLE_OWNER, ownerId);
        Thread.sleep(5L);
        groupService.updateMemberRole(groupId, targetId, GroupService.ROLE_MEMBER, ownerId);
        Thread.sleep(5L);
        groupService.updateMemberRole(groupId, targetId, GroupService.ROLE_OWNER, ownerId);

        ArgumentCaptor<NotificationPayload> captor = ArgumentCaptor.forClass(NotificationPayload.class);
        verify(notificationPublisher, times(3)).publishAfterCommit(captor.capture());
        assertThat(captor.getAllValues())
                .extracting(NotificationPayload::dedupKey)
                .doesNotHaveDuplicates();
    }

    @Test
    void leaveGroupDoesNotPublishRemovedNotification() {
        String groupId = UUID.randomUUID().toString();
        String memberId = UUID.randomUUID().toString();

        when(groupRepository.findByIdForUpdate(groupId)).thenReturn(Optional.of(activeGroup(groupId, "Trip")));
        when(membershipRepository.findByGroupIdAndUserId(groupId, memberId))
                .thenReturn(Optional.of(membership("m-1", groupId, memberId, GroupService.ROLE_MEMBER)));

        groupService.leaveGroup(groupId, memberId);

        verifyNoInteractions(notificationPublisher);
    }

    private static Group activeGroup(String groupId, String name) {
        Group g = new Group();
        g.setGroupId(groupId);
        g.setName(name);
        g.setStatus(GroupService.STATUS_ACTIVE);
        return g;
    }

    private static GroupMembership membership(String id, String groupId, String userId, String role) {
        GroupMembership m = new GroupMembership();
        m.setMembershipId(id);
        m.setGroupId(groupId);
        m.setUserId(userId);
        m.setRole(role);
        return m;
    }
}
