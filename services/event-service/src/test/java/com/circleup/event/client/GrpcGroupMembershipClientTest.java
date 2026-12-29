package com.circleup.event.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import com.circleup.grpc.group.v1.GroupServiceGrpc;
import com.circleup.grpc.group.v1.ListGroupMemberIdsRequest;
import com.circleup.grpc.group.v1.ListGroupMemberIdsResponse;
import com.circleup.grpc.group.v1.MembershipRequest;
import com.circleup.grpc.group.v1.MembershipResponse;

import io.grpc.ManagedChannel;
import io.grpc.Server;
import io.grpc.Status;
import io.grpc.inprocess.InProcessChannelBuilder;
import io.grpc.inprocess.InProcessServerBuilder;
import io.grpc.stub.StreamObserver;

class GrpcGroupMembershipClientTest {

    private Server server;
    private ManagedChannel channel;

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
    void validatesMemberOwnerNonMemberAndListsMembers() throws Exception {
        UUID groupId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID memberId = UUID.randomUUID();
        UUID outsiderId = UUID.randomUUID();

        String name = InProcessServerBuilder.generateName();
        server = InProcessServerBuilder.forName(name)
                .directExecutor()
                .addService(new GroupServiceGrpc.GroupServiceImplBase() {
                    @Override
                    public void validateMembership(
                            MembershipRequest request,
                            StreamObserver<MembershipResponse> responseObserver) {
                        if (ownerId.toString().equals(request.getUserId())) {
                            responseObserver.onNext(MembershipResponse.newBuilder()
                                    .setIsMember(true)
                                    .setRole("OWNER")
                                    .setIsOwner(true)
                                    .build());
                        } else if (memberId.toString().equals(request.getUserId())) {
                            responseObserver.onNext(MembershipResponse.newBuilder()
                                    .setIsMember(true)
                                    .setRole("MEMBER")
                                    .setIsOwner(false)
                                    .build());
                        } else {
                            responseObserver.onNext(MembershipResponse.newBuilder()
                                    .setIsMember(false)
                                    .build());
                        }
                        responseObserver.onCompleted();
                    }

                    @Override
                    public void listGroupMemberIds(
                            ListGroupMemberIdsRequest request,
                            StreamObserver<ListGroupMemberIdsResponse> responseObserver) {
                        responseObserver.onNext(ListGroupMemberIdsResponse.newBuilder()
                                .addMemberUserIds(ownerId.toString())
                                .addMemberUserIds(memberId.toString())
                                .setGroupName("Test Group")
                                .build());
                        responseObserver.onCompleted();
                    }
                })
                .build()
                .start();

        channel = InProcessChannelBuilder.forName(name).directExecutor().build();
        GrpcGroupMembershipClient client = new GrpcGroupMembershipClient(channel, Duration.ofSeconds(2));

        assertThat(client.isGroupMember(groupId, ownerId)).isTrue();
        assertThat(client.isGroupOwner(groupId, ownerId)).isTrue();
        assertThat(client.isGroupMember(groupId, memberId)).isTrue();
        assertThat(client.isGroupOwner(groupId, memberId)).isFalse();
        assertThat(client.isGroupMember(groupId, outsiderId)).isFalse();
        assertThat(client.isGroupOwner(groupId, outsiderId)).isFalse();

        List<UUID> members = client.listGroupMemberIds(groupId, ownerId);
        assertThat(members).containsExactly(ownerId, memberId);
    }

    @Test
    void failsClosedWhenGroupServiceUnavailable() throws Exception {
        UUID groupId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();

        String name = InProcessServerBuilder.generateName();
        server = InProcessServerBuilder.forName(name)
                .directExecutor()
                .addService(new GroupServiceGrpc.GroupServiceImplBase() {
                    @Override
                    public void validateMembership(
                            MembershipRequest request,
                            StreamObserver<MembershipResponse> responseObserver) {
                        responseObserver.onError(Status.UNAVAILABLE.asRuntimeException());
                    }

                    @Override
                    public void listGroupMemberIds(
                            ListGroupMemberIdsRequest request,
                            StreamObserver<ListGroupMemberIdsResponse> responseObserver) {
                        responseObserver.onError(Status.PERMISSION_DENIED.asRuntimeException());
                    }
                })
                .build()
                .start();

        channel = InProcessChannelBuilder.forName(name).directExecutor().build();
        GrpcGroupMembershipClient client = new GrpcGroupMembershipClient(channel, Duration.ofSeconds(2));

        assertThatThrownBy(() -> client.isGroupMember(groupId, userId))
                .isInstanceOf(GroupMembershipUnavailableException.class);
        assertThatThrownBy(() -> client.isGroupOwner(groupId, userId))
                .isInstanceOf(GroupMembershipUnavailableException.class);
        assertThat(client.listGroupMemberIds(groupId, userId)).isEmpty();
    }
}
