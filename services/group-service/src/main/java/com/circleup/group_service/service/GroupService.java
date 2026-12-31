package com.circleup.group_service.service;

import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.circleup.group_service.client.NotificationEventPublisher;
import com.circleup.group_service.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.group_service.client.PlatformRuleClient;
import com.circleup.group_service.dto.GroupCreateRequestDTO;
import com.circleup.group_service.dto.GroupMemberDTO;
import com.circleup.group_service.dto.GroupResponseDTO;
import com.circleup.group_service.dto.GroupSummaryDTO;
import com.circleup.group_service.dto.GroupUpdateRequestDTO;
import com.circleup.group_service.entity.AccountType;
import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.entity.GroupType;
import com.circleup.group_service.entity.Invitation;
import com.circleup.group_service.exception.GroupArchivedException;
import com.circleup.group_service.exception.GroupNotFoundException;
import com.circleup.group_service.exception.GroupOperationForbiddenException;
import com.circleup.group_service.exception.InvalidMemberRoleException;
import com.circleup.group_service.exception.LastOwnerException;
import com.circleup.group_service.exception.MemberNotFoundException;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.repository.InvitationRepository;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;

/**
 * Business layer for group lifecycle, membership, and role management.
 * All caller identities must come from the validated JWT subject.
 */
@Service
public class GroupService {

    public static final String ROLE_OWNER = "OWNER";
    public static final String ROLE_ADMIN = "ADMIN";
    public static final String ROLE_MEMBER = "MEMBER";
    public static final String STATUS_ACTIVE = "ACTIVE";
    public static final String STATUS_ARCHIVED = "ARCHIVED";

    private final GroupRepository groupRepository;
    private final GroupMembershipRepository membershipRepository;
    private final InvitationRepository invitationRepository;
    private final NotificationEventPublisher notificationPublisher;
    private final PlatformRuleClient platformRuleClient;

    @Autowired
    public GroupService(GroupRepository groupRepository,
            GroupMembershipRepository membershipRepository,
            InvitationRepository invitationRepository,
            NotificationEventPublisher notificationPublisher,
            PlatformRuleClient platformRuleClient) {
        this.groupRepository = groupRepository;
        this.membershipRepository = membershipRepository;
        this.invitationRepository = invitationRepository;
        this.notificationPublisher = notificationPublisher;
        this.platformRuleClient = platformRuleClient;
    }

    public GroupService(GroupRepository groupRepository,
            GroupMembershipRepository membershipRepository,
            InvitationRepository invitationRepository,
            NotificationEventPublisher notificationPublisher) {
        this(groupRepository, membershipRepository, invitationRepository, notificationPublisher, null);
    }

    public GroupService(GroupRepository groupRepository,
            GroupMembershipRepository membershipRepository,
            InvitationRepository invitationRepository) {
        this(groupRepository, membershipRepository, invitationRepository, null, null);
    }

    @Transactional
    public GroupResponseDTO createGroup(GroupCreateRequestDTO request, String authenticatedUserId) {
        GroupType requestedType = request.groupType() != null ? request.groupType() : GroupType.COMMON;
        if (requestedType != GroupType.COMMON && platformRuleClient != null && platformRuleClient.isEnabled()) {
            var eligibilityOpt = platformRuleClient.getUserEligibility(authenticatedUserId);
            AccountType accountType = eligibilityOpt.map(GroupEligibilityPolicy::resolveAccountType).orElse(null);
            if (accountType == null) {
                throw new GroupOperationForbiddenException(
                        "Unable to verify account age classification for group type " + requestedType + ".");
            }
            if (!GroupEligibilityPolicy.canCreate(accountType, requestedType)) {
                throw new GroupOperationForbiddenException(
                        accountType + " accounts are not allowed to create " + requestedType + " groups.");
            }
        }

        Instant now = Instant.now();

        Group group = new Group();
        group.setGroupId(UUID.randomUUID().toString());
        group.setName(request.name().trim());
        group.setDescription(request.description() != null ? request.description().trim() : null);
        if (request.photoUrl() != null && !request.photoUrl().isBlank()) {
            group.setPhotoUrl(validateGroupPhotoUrl(request.photoUrl()));
        }
        group.setCreatedByUserId(authenticatedUserId);
        group.setStatus(STATUS_ACTIVE);
        group.setGroupType(requestedType);
        group.setCreatedAt(now);
        group.setUpdatedAt(now);
        group = groupRepository.save(group);

        GroupMembership ownerMembership = new GroupMembership();
        ownerMembership.setMembershipId(UUID.randomUUID().toString());
        ownerMembership.setGroupId(group.getGroupId());
        ownerMembership.setUserId(authenticatedUserId);
        ownerMembership.setRole(ROLE_OWNER);
        ownerMembership.setCreatedAt(now);
        membershipRepository.save(ownerMembership);

        return toResponse(group, List.of(ownerMembership));
    }

    @Transactional(readOnly = true)
    public GroupResponseDTO getGroupById(String groupId, String authenticatedUserId) {
        Group group = requireGroup(groupId);
        requireMember(groupId, authenticatedUserId);
        return toResponse(group, membershipRepository.findByGroupId(groupId));
    }

    @Transactional(readOnly = true)
    public List<GroupSummaryDTO> listGroupsForMember(String authenticatedUserId, boolean includeArchived) {
        List<String> groupIds = membershipRepository.findByUserId(authenticatedUserId).stream()
                .map(GroupMembership::getGroupId)
                .toList();
        return groupRepository.findAllById(groupIds).stream()
                .filter(g -> includeArchived || STATUS_ACTIVE.equals(g.getStatus()))
                .map(this::toSummary)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<GroupMemberDTO> listMembers(String groupId, String authenticatedUserId) {
        requireGroup(groupId);
        requireMember(groupId, authenticatedUserId);
        return membershipRepository.findByGroupId(groupId).stream()
                .map(this::toMemberDto)
                .toList();
    }

    @Transactional
    public GroupResponseDTO updateGroup(String groupId, GroupUpdateRequestDTO request, String authenticatedUserId) {
        Group group = requireGroupForUpdate(groupId);
        requireAdminOrOwner(groupId, authenticatedUserId);
        requireActive(group);

        if (request.name() != null) {
            String trimmedName = request.name().trim();
            if (trimmedName.isEmpty()) {
                throw new IllegalArgumentException("name must not be blank");
            }
            group.setName(trimmedName);
        }
        if (request.description() != null) {
            group.setDescription(request.description().trim());
        }
        if (request.photoUrl() != null) {
            group.setPhotoUrl(validateGroupPhotoUrl(request.photoUrl()));
        }
        group.setUpdatedAt(Instant.now());
        group = groupRepository.save(group);
        return toResponse(group, membershipRepository.findByGroupId(groupId));
    }

    @Transactional
    public GroupResponseDTO archiveGroup(String groupId, String authenticatedUserId) {
        Group group = requireGroupForUpdate(groupId);
        requireOwner(groupId, authenticatedUserId);

        if (STATUS_ARCHIVED.equals(group.getStatus())) {
            throw new GroupArchivedException(groupId);
        }

        Instant now = Instant.now();
        group.setStatus(STATUS_ARCHIVED);
        group.setArchivedAt(now);
        group.setUpdatedAt(now);
        group = groupRepository.save(group);

        List<Invitation> pendingInvites = invitationRepository.findByGroupIdAndStatus(
                groupId, InvitationService.STATUS_PENDING);
        for (Invitation inv : pendingInvites) {
            inv.setStatus(InvitationService.STATUS_CANCELLED);
            inv.setUpdatedAt(now);
        }
        if (!pendingInvites.isEmpty()) {
            invitationRepository.saveAll(pendingInvites);
        }

        return toResponse(group, membershipRepository.findByGroupId(groupId));
    }

    @Transactional
    public GroupMemberDTO updateMemberRole(
            String groupId, String targetUserId, String requestedRole, String authenticatedUserId) {
        Group group = requireGroupForUpdate(groupId);
        String callerRole = requireAdminOrOwnerRole(groupId, authenticatedUserId);
        requireActive(group);

        String normalizedRole = requestedRole == null ? "" : requestedRole.trim().toUpperCase();
        if (!ROLE_OWNER.equals(normalizedRole)
                && !ROLE_ADMIN.equals(normalizedRole)
                && !ROLE_MEMBER.equals(normalizedRole)) {
            throw new InvalidMemberRoleException(requestedRole);
        }

        GroupMembership membership = membershipRepository.findByGroupIdAndUserId(groupId, targetUserId)
                .orElseThrow(() -> new MemberNotFoundException(groupId, targetUserId));

        if (ROLE_OWNER.equals(membership.getRole()) && !ROLE_OWNER.equals(callerRole)) {
            throw new GroupOperationForbiddenException(
                    "Admins cannot demote or change the role of the group owner.");
        }

        if (ROLE_OWNER.equals(normalizedRole) && !ROLE_OWNER.equals(callerRole)) {
            throw new GroupOperationForbiddenException(
                    "Only the group owner can assign ownership.");
        }

        if (ROLE_OWNER.equals(membership.getRole()) && !ROLE_OWNER.equals(normalizedRole)) {
            long ownerCount = membershipRepository.countByGroupIdAndRole(groupId, ROLE_OWNER);
            if (ownerCount <= 1) {
                throw new LastOwnerException(
                        "Cannot demote the last OWNER of group " + groupId + ". Transfer ownership or promote another member first.");
            }
        }

        String previousRole = membership.getRole();
        membership.setRole(normalizedRole);
        membership = membershipRepository.save(membership);

        if (notificationPublisher != null && !previousRole.equals(normalizedRole)) {
            long eventEpochMilli = Instant.now().toEpochMilli();
            String dedupKey = "GROUP_ROLE_CHANGED:" + groupId + ":" + targetUserId + ":"
                    + normalizedRole + ":" + eventEpochMilli;
            notificationPublisher.publishAfterCommit(new NotificationPayload(
                    targetUserId,
                    authenticatedUserId,
                    NotificationType.GROUP_ROLE_CHANGED,
                    "Group role updated",
                    "Your role in " + group.getName() + " was changed to " + normalizedRole + ".",
                    NotificationReferenceType.GROUP,
                    groupId,
                    groupId,
                    dedupKey));
        }
        return toMemberDto(membership);
    }

    @Transactional
    public GroupResponseDTO transferOwnership(String groupId, String newOwnerUserId, String authenticatedUserId) {
        Group group = requireGroupForUpdate(groupId);
        requireOwner(groupId, authenticatedUserId);
        requireActive(group);

        if (authenticatedUserId.equals(newOwnerUserId)) {
            return toResponse(group, membershipRepository.findByGroupId(groupId));
        }

        GroupMembership currentOwner = membershipRepository.findByGroupIdAndUserId(groupId, authenticatedUserId)
                .orElseThrow(() -> new MemberNotFoundException(groupId, authenticatedUserId));
        GroupMembership nextOwner = membershipRepository.findByGroupIdAndUserId(groupId, newOwnerUserId)
                .orElseThrow(() -> new MemberNotFoundException(groupId, newOwnerUserId));

        currentOwner.setRole(ROLE_ADMIN);
        nextOwner.setRole(ROLE_OWNER);
        membershipRepository.save(currentOwner);
        membershipRepository.save(nextOwner);

        if (notificationPublisher != null) {
            long eventEpochMilli = Instant.now().toEpochMilli();
            notificationPublisher.publishAfterCommit(new NotificationPayload(
                    newOwnerUserId,
                    authenticatedUserId,
                    NotificationType.GROUP_ROLE_CHANGED,
                    "You are now the group owner",
                    "Ownership of " + group.getName() + " was transferred to you.",
                    NotificationReferenceType.GROUP,
                    groupId,
                    groupId,
                    "GROUP_OWNERSHIP_TRANSFERRED:" + groupId + ":" + newOwnerUserId + ":" + eventEpochMilli));
        }

        return toResponse(group, membershipRepository.findByGroupId(groupId));
    }

    @Transactional
    public void removeMember(String groupId, String targetUserId, String authenticatedUserId) {
        Group group = requireGroupForUpdate(groupId);
        String callerRole = requireAdminOrOwnerRole(groupId, authenticatedUserId);
        requireActive(group);

        GroupMembership membership = membershipRepository.findByGroupIdAndUserId(groupId, targetUserId)
                .orElseThrow(() -> new MemberNotFoundException(groupId, targetUserId));

        if (ROLE_OWNER.equals(membership.getRole()) && !ROLE_OWNER.equals(callerRole)) {
            throw new GroupOperationForbiddenException(
                    "Admins cannot remove the group owner.");
        }

        if (ROLE_OWNER.equals(membership.getRole())) {
            long ownerCount = membershipRepository.countByGroupIdAndRole(groupId, ROLE_OWNER);
            if (ownerCount <= 1) {
                throw new LastOwnerException(
                        "Cannot remove the last OWNER of group " + groupId + ". Transfer ownership first.");
            }
        }

        assertMinGroupSizeNotViolated(groupId);
        String membershipId = membership.getMembershipId();
        String groupName = group.getName();
        membershipRepository.delete(membership);

        if (notificationPublisher != null) {
            String dedupKey = "GROUP_MEMBER_REMOVED:" + groupId + ":" + targetUserId + ":" + membershipId;
            notificationPublisher.publishAfterCommit(new NotificationPayload(
                    targetUserId,
                    authenticatedUserId,
                    NotificationType.GROUP_MEMBER_REMOVED,
                    "Removed from group",
                    "You were removed from " + groupName + ".",
                    NotificationReferenceType.GROUP,
                    groupId,
                    groupId,
                    dedupKey));
        }
    }

    @Transactional
    public void leaveGroup(String groupId, String authenticatedUserId) {
        Group group = requireGroupForUpdate(groupId);
        requireActive(group);

        GroupMembership membership = membershipRepository.findByGroupIdAndUserId(groupId, authenticatedUserId)
                .orElseThrow(() -> new GroupOperationForbiddenException(
                        "You are not a member of group " + groupId));

        boolean isLastOwner = ROLE_OWNER.equals(membership.getRole())
                && membershipRepository.countByGroupIdAndRole(groupId, ROLE_OWNER) <= 1;

        if (isLastOwner) {
            List<GroupMembership> remaining = membershipRepository.findByGroupId(groupId).stream()
                    .filter(m -> !authenticatedUserId.equals(m.getUserId()))
                    .sorted(Comparator
                            .comparing((GroupMembership m) -> ROLE_ADMIN.equals(m.getRole()) ? 0 : 1)
                            .thenComparing(m -> m.getCreatedAt() != null ? m.getCreatedAt() : Instant.EPOCH))
                    .toList();
            if (remaining.isEmpty()) {
                throw new LastOwnerException(
                        "Cannot leave group " + groupId + " as the last member. Archive the group instead.");
            }
            assertMinGroupSizeNotViolated(groupId);
            GroupMembership successor = remaining.get(0);
            successor.setRole(ROLE_OWNER);
            membershipRepository.save(successor);
            membershipRepository.delete(membership);

            if (notificationPublisher != null) {
                long eventEpochMilli = Instant.now().toEpochMilli();
                notificationPublisher.publishAfterCommit(new NotificationPayload(
                        successor.getUserId(),
                        authenticatedUserId,
                        NotificationType.GROUP_ROLE_CHANGED,
                        "You are now the group owner",
                        "You were promoted to owner of " + group.getName() + " after the previous owner left.",
                        NotificationReferenceType.GROUP,
                        groupId,
                        groupId,
                        "GROUP_AUTO_PROMOTE_OWNER:" + groupId + ":" + successor.getUserId() + ":" + eventEpochMilli));
            }
            return;
        }

        assertMinGroupSizeNotViolated(groupId);
        membershipRepository.delete(membership);
    }

    private void assertMinGroupSizeNotViolated(String groupId) {
        if (platformRuleClient == null || !platformRuleClient.isEnabled()) {
            return;
        }
        var minOpt = platformRuleClient.getOptionalLongRule("group.size.min", null, null);
        if (minOpt.isPresent()) {
            long currentCount = membershipRepository.countByGroupId(groupId);
            if (currentCount <= minOpt.getAsLong()) {
                throw new GroupOperationForbiddenException(
                        "Cannot reduce group below the minimum allowed size (" + minOpt.getAsLong() + " members)."
                );
            }
        }
    }

    private Group requireGroup(String groupId) {
        return groupRepository.findById(groupId)
                .orElseThrow(() -> new GroupNotFoundException(groupId));
    }

    private Group requireGroupForUpdate(String groupId) {
        return groupRepository.findByIdForUpdate(groupId)
                .orElseThrow(() -> new GroupNotFoundException(groupId));
    }

    private void requireActive(Group group) {
        if (STATUS_ARCHIVED.equals(group.getStatus())) {
            throw new GroupArchivedException(group.getGroupId());
        }
    }

    private void requireMember(String groupId, String userId) {
        if (!membershipRepository.existsByGroupIdAndUserId(groupId, userId)) {
            throw new GroupOperationForbiddenException(
                    "You must be a member of this group to view it");
        }
    }

    private void requireOwner(String groupId, String userId) {
        boolean isOwner = membershipRepository.findByGroupIdAndUserId(groupId, userId)
                .map(m -> ROLE_OWNER.equals(m.getRole()))
                .orElse(false);
        if (!isOwner) {
            throw new GroupOperationForbiddenException(
                    "Only a group owner may perform this operation");
        }
    }

    private void requireAdminOrOwner(String groupId, String userId) {
        requireAdminOrOwnerRole(groupId, userId);
    }

    private String requireAdminOrOwnerRole(String groupId, String userId) {
        return membershipRepository.findByGroupIdAndUserId(groupId, userId)
                .map(GroupMembership::getRole)
                .filter(role -> ROLE_OWNER.equals(role) || ROLE_ADMIN.equals(role))
                .orElseThrow(() -> new GroupOperationForbiddenException(
                        "Only a group owner or admin may perform this operation"));
    }

    private String validateGroupPhotoUrl(String rawUrl) {
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if (trimmed.length() > 512) {
            throw new IllegalArgumentException("photoUrl must be at most 512 characters");
        }
        if (!trimmed.startsWith("/api/media/groups/")) {
            throw new IllegalArgumentException("photoUrl must reference a Media Service group photo path.");
        }
        return trimmed;
    }

    private GroupResponseDTO toResponse(Group group, List<GroupMembership> memberships) {
        List<GroupMemberDTO> members = memberships.stream()
                .map(this::toMemberDto)
                .toList();
        return new GroupResponseDTO(
                group.getGroupId(),
                group.getName(),
                group.getDescription(),
                group.getCreatedByUserId(),
                group.getCreatedAt(),
                members,
                group.getStatus(),
                group.getArchivedAt(),
                group.getUpdatedAt(),
                group.getGroupType(),
                group.getPhotoUrl());
    }

    private GroupMemberDTO toMemberDto(GroupMembership membership) {
        return new GroupMemberDTO(
                membership.getUserId(),
                membership.getRole(),
                membership.getCreatedAt());
    }

    private GroupSummaryDTO toSummary(Group group) {
        return new GroupSummaryDTO(
                group.getGroupId(),
                group.getName(),
                group.getDescription(),
                group.getCreatedByUserId(),
                group.getCreatedAt(),
                group.getStatus(),
                group.getArchivedAt(),
                group.getUpdatedAt(),
                group.getGroupType(),
                group.getPhotoUrl());
    }
}
