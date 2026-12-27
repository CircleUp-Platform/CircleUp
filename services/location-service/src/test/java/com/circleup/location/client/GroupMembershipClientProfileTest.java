package com.circleup.location.client;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GroupMembershipClientProfileTest {

	private final ApplicationContextRunner contextRunner = new ApplicationContextRunner()
			.withUserConfiguration(
					HttpGroupMembershipClient.class,
					GrpcGroupMembershipClient.class,
					LocalDevGroupMembershipClient.class
			)
			.withPropertyValues(
					"circleup.group-service.base-url=http://circleup-group:8083",
					"circleup.group-service.grpc.target=circleup-group:9093",
					"circleup.group-service.grpc.tls-enabled=false"
			);

	@Test
	void defaultProfileUsesHttpGroupMembershipClientOnly() {
		contextRunner.run(context -> {
			assertThat(context).hasSingleBean(GroupMembershipClient.class);
			assertThat(context).hasSingleBean(HttpGroupMembershipClient.class);
			assertThat(context).doesNotHaveBean(GrpcGroupMembershipClient.class);
			assertThat(context).doesNotHaveBean(LocalDevGroupMembershipClient.class);
		});
	}

	@Test
	void grpcTransportSelectsGrpcGroupMembershipClientOnly() {
		contextRunner.withPropertyValues("circleup.group-service.transport=grpc").run(context -> {
			assertThat(context).hasSingleBean(GroupMembershipClient.class);
			assertThat(context).hasSingleBean(GrpcGroupMembershipClient.class);
			assertThat(context).doesNotHaveBean(HttpGroupMembershipClient.class);
			assertThat(context).doesNotHaveBean(LocalDevGroupMembershipClient.class);
		});
	}

	@Test
	void localDevProfileActivatesLocalDevClientOnly() {
		contextRunner.withPropertyValues(
				"spring.profiles.active=local-dev",
				"circleup.group-service.transport=grpc"
		).run(context -> {
			assertThat(context).hasSingleBean(GroupMembershipClient.class);
			assertThat(context).hasSingleBean(LocalDevGroupMembershipClient.class);
			assertThat(context).doesNotHaveBean(HttpGroupMembershipClient.class);
			assertThat(context).doesNotHaveBean(GrpcGroupMembershipClient.class);
			assertTrue(context.getBean(GroupMembershipClient.class).isGroupMember(UUID.randomUUID(), UUID.randomUUID()));
		});
	}
}
