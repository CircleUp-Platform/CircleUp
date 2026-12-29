package com.circleup.group_service.grpc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.grpc.group.v1.GroupServiceGrpc;
import com.circleup.grpc.group.v1.MembershipRequest;
import com.circleup.grpc.group.v1.MembershipResponse;

import io.grpc.ManagedChannel;
import io.grpc.Server;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.inprocess.InProcessChannelBuilder;
import io.grpc.inprocess.InProcessServerBuilder;

class GroupGrpcServiceTest {

    private GroupMembershipRepository membershipRepository;
    private Server server;
    private ManagedChannel channel;
    private GroupServiceGrpc.GroupServiceBlockingStub stub;

    @BeforeEach
    void setUp() throws Exception {
        membershipRepository = Mockito.mock(GroupMembershipRepository.class);
        String serverName = InProcessServerBuilder.generateName();
        server = InProcessServerBuilder.forName(serverName)
                .directExecutor()
                .addService(new GroupGrpcService(membershipRepository))
                .build()
                .start();
        channel = InProcessChannelBuilder.forName(serverName)
                .directExecutor()
                .build();
        stub = GroupServiceGrpc.newBlockingStub(channel);
    }

    @AfterEach
    void tearDown() {
        if (channel != null) {
            channel.shutdownNow();
        }
        if (server != null) {
            server.shutdownNow();
        }
    }

    @Test
    void returnsTrueForValidMemberAndFalseForNonMember() {
        String groupId = UUID.randomUUID().toString();
        String memberId = UUID.randomUUID().toString();
        String nonMemberId = UUID.randomUUID().toString();

        when(membershipRepository.existsByGroupIdAndUserId(groupId, memberId)).thenReturn(true);
        when(membershipRepository.existsByGroupIdAndUserId(groupId, nonMemberId)).thenReturn(false);

        MembershipResponse memberResp = stub.validateMembership(MembershipRequest.newBuilder()
                .setGroupId(groupId)
                .setUserId(memberId)
                .build());
        assertThat(memberResp.getIsMember()).isTrue();
        assertThat(memberResp.getMessage()).contains("member");

        MembershipResponse nonMemberResp = stub.validateMembership(MembershipRequest.newBuilder()
                .setGroupId(groupId)
                .setUserId(nonMemberId)
                .build());
        assertThat(nonMemberResp.getIsMember()).isFalse();
        assertThat(nonMemberResp.getIsOwner()).isFalse();
    }

    @Test
    void returnsRoleAndIsOwnerForOwnerMembership() {
        String groupId = UUID.randomUUID().toString();
        String ownerId = UUID.randomUUID().toString();
        String memberId = UUID.randomUUID().toString();

        com.circleup.group_service.entity.GroupMembership ownerMembership =
                Mockito.mock(com.circleup.group_service.entity.GroupMembership.class);
        when(ownerMembership.getRole()).thenReturn("OWNER");
        when(membershipRepository.findByGroupIdAndUserId(groupId, ownerId))
                .thenReturn(java.util.Optional.of(ownerMembership));

        com.circleup.group_service.entity.GroupMembership regularMembership =
                Mockito.mock(com.circleup.group_service.entity.GroupMembership.class);
        when(regularMembership.getRole()).thenReturn("MEMBER");
        when(membershipRepository.findByGroupIdAndUserId(groupId, memberId))
                .thenReturn(java.util.Optional.of(regularMembership));

        MembershipResponse ownerResp = stub.validateMembership(MembershipRequest.newBuilder()
                .setGroupId(groupId)
                .setUserId(ownerId)
                .build());
        assertThat(ownerResp.getIsMember()).isTrue();
        assertThat(ownerResp.getRole()).isEqualTo("OWNER");
        assertThat(ownerResp.getIsOwner()).isTrue();

        MembershipResponse memberResp = stub.validateMembership(MembershipRequest.newBuilder()
                .setGroupId(groupId)
                .setUserId(memberId)
                .build());
        assertThat(memberResp.getIsMember()).isTrue();
        assertThat(memberResp.getRole()).isEqualTo("MEMBER");
        assertThat(memberResp.getIsOwner()).isFalse();
    }

    @Test
    void rejectsInvalidUserIdAndGroupIdWithInvalidArgument() {
        String validUuid = UUID.randomUUID().toString();

        assertThatThrownBy(() -> stub.validateMembership(MembershipRequest.newBuilder()
                .setGroupId(validUuid)
                .setUserId("not-a-uuid")
                .build()))
                .isInstanceOf(StatusRuntimeException.class)
                .extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
                .isEqualTo(Status.Code.INVALID_ARGUMENT);

        assertThatThrownBy(() -> stub.validateMembership(MembershipRequest.newBuilder()
                .setGroupId("   ")
                .setUserId(validUuid)
                .build()))
                .isInstanceOf(StatusRuntimeException.class)
                .extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
                .isEqualTo(Status.Code.INVALID_ARGUMENT);
    }
}
