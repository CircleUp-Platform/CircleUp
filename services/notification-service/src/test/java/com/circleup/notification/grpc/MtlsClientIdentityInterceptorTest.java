package com.circleup.notification.grpc;

import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;

import javax.net.ssl.SSLPeerUnverifiedException;
import javax.net.ssl.SSLSession;
import javax.security.auth.x500.X500Principal;

import com.circleup.grpc.notification.v1.NotificationServiceGrpc;

import io.grpc.Attributes;
import io.grpc.Grpc;
import io.grpc.Metadata;
import io.grpc.ServerCall;
import io.grpc.ServerCallHandler;
import io.grpc.Status;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MtlsClientIdentityInterceptorTest {

	@Test
	void rejectsCallWithoutSslSessionAsUnauthenticated() {
		MtlsClientIdentityInterceptor interceptor = new MtlsClientIdentityInterceptor(Set.of("circleup-group"));
		ServerCall<Object, Object> call = mockCall(Attributes.EMPTY);
		AtomicReference<Status> closedStatus = captureCloseStatus(call);
		ServerCallHandler<Object, Object> next = mock(ServerCallHandler.class);

		interceptor.interceptCall(call, new Metadata(), next);

		assertThat(closedStatus.get().getCode()).isEqualTo(Status.Code.UNAUTHENTICATED);
		verify(next, never()).startCall(any(), any());
	}

	@Test
	void rejectsCallWithUnverifiedPeerCertAsUnauthenticated() throws Exception {
		SSLSession session = mock(SSLSession.class);
		when(session.getPeerCertificates()).thenThrow(new SSLPeerUnverifiedException("unverified"));

		MtlsClientIdentityInterceptor interceptor = new MtlsClientIdentityInterceptor(Set.of("circleup-group"));
		ServerCall<Object, Object> call = mockCall(Attributes.newBuilder()
				.set(Grpc.TRANSPORT_ATTR_SSL_SESSION, session)
				.build());
		AtomicReference<Status> closedStatus = captureCloseStatus(call);
		ServerCallHandler<Object, Object> next = mock(ServerCallHandler.class);

		interceptor.interceptCall(call, new Metadata(), next);

		assertThat(closedStatus.get().getCode()).isEqualTo(Status.Code.UNAUTHENTICATED);
		verify(next, never()).startCall(any(), any());
	}

	@Test
	void rejectsUnauthorizedClientIdentityAsPermissionDenied() throws Exception {
		X509Certificate cert = mock(X509Certificate.class);
		when(cert.getSubjectAlternativeNames()).thenReturn(List.of(List.of(2, "circleup-unknown")));
		SSLSession session = mock(SSLSession.class);
		when(session.getPeerCertificates()).thenReturn(new Certificate[]{cert});

		MtlsClientIdentityInterceptor interceptor = new MtlsClientIdentityInterceptor(Set.of("circleup-group"));
		ServerCall<Object, Object> call = mockCall(Attributes.newBuilder()
				.set(Grpc.TRANSPORT_ATTR_SSL_SESSION, session)
				.build());
		AtomicReference<Status> closedStatus = captureCloseStatus(call);
		ServerCallHandler<Object, Object> next = mock(ServerCallHandler.class);

		interceptor.interceptCall(call, new Metadata(), next);

		assertThat(closedStatus.get().getCode()).isEqualTo(Status.Code.PERMISSION_DENIED);
		verify(next, never()).startCall(any(), any());
	}

	@Test
	void allowsAuthorizedClientBySanDns() throws Exception {
		X509Certificate cert = mock(X509Certificate.class);
		when(cert.getSubjectAlternativeNames()).thenReturn(List.of(List.of(2, "circleup-group")));
		SSLSession session = mock(SSLSession.class);
		when(session.getPeerCertificates()).thenReturn(new Certificate[]{cert});

		MtlsClientIdentityInterceptor interceptor = new MtlsClientIdentityInterceptor(Set.of("circleup-group"));
		ServerCall<Object, Object> call = mockCall(Attributes.newBuilder()
				.set(Grpc.TRANSPORT_ATTR_SSL_SESSION, session)
				.build());
		ServerCallHandler<Object, Object> next = mock(ServerCallHandler.class);

		interceptor.interceptCall(call, new Metadata(), next);

		verify(call, never()).close(any(), any());
		verify(next).startCall(any(), any());
	}

	@Test
	void allowsAuthorizedClientByCnFallback() throws Exception {
		X509Certificate cert = mock(X509Certificate.class);
		when(cert.getSubjectAlternativeNames()).thenReturn(null);
		when(cert.getSubjectX500Principal()).thenReturn(new X500Principal("CN=circleup-report,O=CircleUp"));
		SSLSession session = mock(SSLSession.class);
		when(session.getPeerCertificates()).thenReturn(new Certificate[]{cert});

		MtlsClientIdentityInterceptor interceptor = new MtlsClientIdentityInterceptor(Set.of("circleup-report"));
		ServerCall<Object, Object> call = mockCall(Attributes.newBuilder()
				.set(Grpc.TRANSPORT_ATTR_SSL_SESSION, session)
				.build());
		ServerCallHandler<Object, Object> next = mock(ServerCallHandler.class);

		interceptor.interceptCall(call, new Metadata(), next);

		verify(call, never()).close(any(), any());
		verify(next).startCall(any(), any());
	}

	@Test
	void rejectsWhenAllowlistIsEmpty() {
		MtlsClientIdentityInterceptor interceptor = new MtlsClientIdentityInterceptor(Set.of());
		ServerCall<Object, Object> call = mockCall(Attributes.EMPTY);
		AtomicReference<Status> closedStatus = captureCloseStatus(call);
		ServerCallHandler<Object, Object> next = mock(ServerCallHandler.class);

		interceptor.interceptCall(call, new Metadata(), next);

		assertThat(closedStatus.get().getCode()).isEqualTo(Status.Code.PERMISSION_DENIED);
		verify(next, never()).startCall(any(), any());
	}

	@Test
	void lifecycleRefusesPlaintextInProdProfile() {
		GrpcServerProperties props = new GrpcServerProperties();
		props.setEnabled(true);
		props.setTlsEnabled(false);

		MockEnvironment env = new MockEnvironment();
		env.setActiveProfiles("prod");

		GrpcServerLifecycle lifecycle = new GrpcServerLifecycle(props, mock(NotificationGrpcService.class), env);
		assertThatThrownBy(lifecycle::start)
				.isInstanceOf(IllegalStateException.class)
				.hasMessageContaining("Plaintext gRPC is forbidden");
	}

	@Test
	void lifecycleFailsFastWhenMtlsCertsAreMissing() {
		GrpcServerProperties props = new GrpcServerProperties();
		props.setEnabled(true);
		props.setTlsEnabled(true);
		props.setCertChainPath("");
		props.setPrivateKeyPath("");
		props.setTrustCertPath("");

		GrpcServerLifecycle lifecycle = new GrpcServerLifecycle(
				props, mock(NotificationGrpcService.class), new MockEnvironment());
		assertThatThrownBy(lifecycle::start)
				.isInstanceOf(IllegalStateException.class)
				.hasMessageContaining("Required mTLS file path is not configured");
	}

	@SuppressWarnings("unchecked")
	private static ServerCall<Object, Object> mockCall(Attributes attributes) {
		ServerCall<Object, Object> call = mock(ServerCall.class);
		when(call.getAttributes()).thenReturn(attributes);
		when(call.getMethodDescriptor()).thenReturn((io.grpc.MethodDescriptor) NotificationServiceGrpc.getCreateNotificationMethod());
		return call;
	}

	private static AtomicReference<Status> captureCloseStatus(ServerCall<Object, Object> call) {
		AtomicReference<Status> ref = new AtomicReference<>();
		doAnswer(invocation -> {
			ref.set(invocation.getArgument(0));
			return null;
		}).when(call).close(any(Status.class), any(Metadata.class));
		return ref;
	}
}
