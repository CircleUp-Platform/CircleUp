package com.circleup.group_service.grpc;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.service.GroupService;
import com.circleup.grpc.group.v1.GroupServiceGrpc;
import com.circleup.grpc.group.v1.ListGroupMemberIdsRequest;
import com.circleup.grpc.group.v1.ListGroupMemberIdsResponse;
import com.circleup.grpc.group.v1.MembershipRequest;
import com.circleup.grpc.group.v1.MembershipResponse;

import io.grpc.Status;
import io.grpc.stub.StreamObserver;

/**
 * gRPC endpoint exposing group membership validation to mutually authenticated internal services.
 * Reuses {@link GroupMembershipRepository} directly without exposing JPA entities.
 */
@Service
public class GroupGrpcService extends GroupServiceGrpc.GroupServiceImplBase {

    private final GroupMembershipRepository membershipRepository;
    private final GroupRepository groupRepository;

    @Autowired
    public GroupGrpcService(GroupMembershipRepository membershipRepository, GroupRepository groupRepository) {
        this.membershipRepository = membershipRepository;
        this.groupRepository = groupRepository;
    }

    public GroupGrpcService(GroupMembershipRepository membershipRepository) {
        this(membershipRepository, null);
    }

    @Override
    @Transactional(readOnly = true)
    public void validateMembership(
            MembershipRequest request,
            StreamObserver<MembershipResponse> responseObserver) {
        String rawUserId = request != null ? request.getUserId() : null;
        String rawGroupId = request != null ? request.getGroupId() : null;

        String canonicalUserId = parseCanonicalUuid(rawUserId, "user_id", responseObserver);
        if (canonicalUserId == null) {
            return;
        }
        String canonicalGroupId = parseCanonicalUuid(rawGroupId, "group_id", responseObserver);
        if (canonicalGroupId == null) {
            return;
        }

        Optional<GroupMembership> membershipOpt = membershipRepository.findByGroupIdAndUserId(canonicalGroupId, canonicalUserId);
        if (membershipOpt.isPresent()) {
            String role = membershipOpt.get().getRole() != null ? membershipOpt.get().getRole().trim() : "";
            boolean isOwner = "OWNER".equalsIgnoreCase(role);
            MembershipResponse response = MembershipResponse.newBuilder()
                    .setIsMember(true)
                    .setRole(role)
                    .setIsOwner(isOwner)
                    .setMessage("User is a member of the group.")
                    .build();
            responseObserver.onNext(response);
            responseObserver.onCompleted();
            return;
        }

        boolean exists = membershipRepository.existsByGroupIdAndUserId(canonicalGroupId, canonicalUserId);
        MembershipResponse response = MembershipResponse.newBuilder()
                .setIsMember(exists)
                .setMessage(exists ? "User is a member of the group." : "User is not a member of the group.")
                .build();

        responseObserver.onNext(response);
        responseObserver.onCompleted();
    }

    @Override
    @Transactional(readOnly = true)
    public void listGroupMemberIds(
            ListGroupMemberIdsRequest request,
            StreamObserver<ListGroupMemberIdsResponse> responseObserver) {
        String rawGroupId = request != null ? request.getGroupId() : null;
        String canonicalGroupId = parseCanonicalUuid(rawGroupId, "group_id", responseObserver);
        if (canonicalGroupId == null) {
            return;
        }
        if (groupRepository == null) {
            responseObserver.onError(Status.INTERNAL
                    .withDescription("Group repository is not configured.")
                    .asRuntimeException());
            return;
        }

        Optional<Group> groupOpt = groupRepository.findById(canonicalGroupId);
        if (groupOpt.isEmpty()) {
            responseObserver.onError(Status.NOT_FOUND
                    .withDescription("Group not found.")
                    .asRuntimeException());
            return;
        }
        Group group = groupOpt.get();
        if (!GroupService.STATUS_ACTIVE.equals(group.getStatus())) {
            responseObserver.onError(Status.FAILED_PRECONDITION
                    .withDescription("Group is not active.")
                    .asRuntimeException());
            return;
        }

        List<String> memberIds = membershipRepository.findByGroupId(canonicalGroupId).stream()
                .map(GroupMembership::getUserId)
                .distinct()
                .toList();

        ListGroupMemberIdsResponse response = ListGroupMemberIdsResponse.newBuilder()
                .addAllMemberUserIds(memberIds)
                .setGroupName(group.getName() != null ? group.getName() : "")
                .build();

        responseObserver.onNext(response);
        responseObserver.onCompleted();
    }

    private static String parseCanonicalUuid(
            String rawValue,
            String fieldName,
            StreamObserver<?> responseObserver) {
        if (rawValue == null || rawValue.isBlank()) {
            responseObserver.onError(Status.INVALID_ARGUMENT
                    .withDescription(fieldName + " must be a valid UUID.")
                    .asRuntimeException());
            return null;
        }
        try {
            return UUID.fromString(rawValue.trim()).toString();
        } catch (IllegalArgumentException ex) {
            responseObserver.onError(Status.INVALID_ARGUMENT
                    .withDescription(fieldName + " must be a valid UUID.")
                    .asRuntimeException());
            return null;
        }
    }
}
