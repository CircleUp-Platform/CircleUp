package com.circleup.group_service.grpc;

import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import javax.net.ssl.SSLSession;

import org.junit.jupiter.api.Test;

import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.service.GroupService;
import com.circleup.grpc.group.v1.GroupServiceGrpc;
import com.circleup.grpc.group.v1.ListGroupMemberIdsRequest;
import com.circleup.grpc.group.v1.ListGroupMemberIdsResponse;

import io.grpc.Attributes;
import io.grpc.Grpc;
import io.grpc.ManagedChannel;
import io.grpc.Metadata;
import io.grpc.Server;
import io.grpc.ServerCall;
import io.grpc.ServerCallHandler;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.inprocess.InProcessChannelBuilder;
import io.grpc.inprocess.InProcessServerBuilder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class GroupGrpcListMembersTest {

    @Test
    void returnsActiveGroupMemberIdsAndName() throws Exception {
        GroupMembershipRepository membershipRepo = mock(GroupMembershipRepository.class);
        GroupRepository groupRepo = mock(GroupRepository.class);
        String groupId = UUID.randomUUID().toString();
        String u1 = UUID.randomUUID().toString();
        String u2 = UUID.randomUUID().toString();

        Group group = new Group();
        group.setGroupId(groupId);
        group.setName("Study Group");
        group.setStatus(GroupService.STATUS_ACTIVE);

        GroupMembership m1 = new GroupMembership();
        m1.setUserId(u1);
        GroupMembership m2 = new GroupMembership();
        m2.setUserId(u2);

        when(groupRepo.findById(groupId)).thenReturn(Optional.of(group));
        when(membershipRepo.findByGroupId(groupId)).thenReturn(List.of(m1, m2));

        GroupGrpcService service = new GroupGrpcService(membershipRepo, groupRepo);
        String name = InProcessServerBuilder.generateName();
        Server server = InProcessServerBuilder.forName(name).directExecutor().addService(service).build().start();
        ManagedChannel channel = InProcessChannelBuilder.forName(name).directExecutor().build();
        try {
            ListGroupMemberIdsResponse resp = GroupServiceGrpc.newBlockingStub(channel)
                    .listGroupMemberIds(ListGroupMemberIdsRequest.newBuilder().setGroupId(groupId).build());
            assertThat(resp.getGroupName()).isEqualTo("Study Group");
            assertThat(resp.getMemberUserIdsList()).containsExactlyInAnyOrder(u1, u2);
        } finally {
            channel.shutdownNow();
            server.shutdownNow();
        }
    }

    @Test
    void rejectsArchivedGroupAndMissingGroup() throws Exception {
        GroupMembershipRepository membershipRepo = mock(GroupMembershipRepository.class);
        GroupRepository groupRepo = mock(GroupRepository.class);
        String archivedId = UUID.randomUUID().toString();
        String missingId = UUID.randomUUID().toString();

        Group archived = new Group();
        archived.setGroupId(archivedId);
        archived.setStatus(GroupService.STATUS_ARCHIVED);
        when(groupRepo.findById(archivedId)).thenReturn(Optional.of(archived));
        when(groupRepo.findById(missingId)).thenReturn(Optional.empty());

        GroupGrpcService service = new GroupGrpcService(membershipRepo, groupRepo);
        String name = InProcessServerBuilder.generateName();
        Server server = InProcessServerBuilder.forName(name).directExecutor().addService(service).build().start();
        ManagedChannel channel = InProcessChannelBuilder.forName(name).directExecutor().build();
        try {
            GroupServiceGrpc.GroupServiceBlockingStub stub = GroupServiceGrpc.newBlockingStub(channel);
            assertThatThrownBy(() -> stub.listGroupMemberIds(ListGroupMemberIdsRequest.newBuilder().setGroupId(archivedId).build()))
                    .isInstanceOf(StatusRuntimeException.class)
                    .extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
                    .isEqualTo(Status.Code.FAILED_PRECONDITION);
            assertThatThrownBy(() -> stub.listGroupMemberIds(ListGroupMemberIdsRequest.newBuilder().setGroupId(missingId).build()))
                    .isInstanceOf(StatusRuntimeException.class)
                    .extracting(ex -> ((StatusRuntimeException) ex).getStatus().getCode())
                    .isEqualTo(Status.Code.NOT_FOUND);
        } finally {
            channel.shutdownNow();
            server.shutdownNow();
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void restrictsListGroupMemberIdsStrictlyToCallServiceIdentity() throws Exception {
        MtlsClientIdentityInterceptor interceptor =
                new MtlsClientIdentityInterceptor(Set.of("circleup-expense", "circleup-media", "circleup-call"));

        // circleup-expense MUST be denied ListGroupMemberIds
        X509Certificate expenseCert = mock(X509Certificate.class);
        when(expenseCert.getSubjectAlternativeNames()).thenReturn(List.of(List.of(2, "circleup-expense")));
        SSLSession expenseSession = mock(SSLSession.class);
        when(expenseSession.getPeerCertificates()).thenReturn(new Certificate[]{expenseCert});
        ServerCall<Object, Object> expenseCall = mock(ServerCall.class);
        when(expenseCall.getAttributes()).thenReturn(Attributes.newBuilder().set(Grpc.TRANSPORT_ATTR_SSL_SESSION, expenseSession).build());
        when(expenseCall.getMethodDescriptor()).thenReturn((io.grpc.MethodDescriptor) GroupServiceGrpc.getListGroupMemberIdsMethod());
        AtomicReference<Status> closed = new AtomicReference<>();
        doAnswer(inv -> { closed.set(inv.getArgument(0)); return null; }).when(expenseCall).close(any(), any());
        ServerCallHandler<Object, Object> next = mock(ServerCallHandler.class);

        interceptor.interceptCall(expenseCall, new Metadata(), next);
        assertThat(closed.get().getCode()).isEqualTo(Status.Code.PERMISSION_DENIED);
        verify(next, never()).startCall(any(), any());

        // circleup-call MUST be allowed ListGroupMemberIds
        X509Certificate callCert = mock(X509Certificate.class);
        when(callCert.getSubjectAlternativeNames()).thenReturn(List.of(List.of(2, "circleup-call")));
        SSLSession callSession = mock(SSLSession.class);
        when(callSession.getPeerCertificates()).thenReturn(new Certificate[]{callCert});
        ServerCall<Object, Object> callReq = mock(ServerCall.class);
        when(callReq.getAttributes()).thenReturn(Attributes.newBuilder().set(Grpc.TRANSPORT_ATTR_SSL_SESSION, callSession).build());
        when(callReq.getMethodDescriptor()).thenReturn((io.grpc.MethodDescriptor) GroupServiceGrpc.getListGroupMemberIdsMethod());

        interceptor.interceptCall(callReq, new Metadata(), next);
        verify(next).startCall(any(), any());
    }
}
