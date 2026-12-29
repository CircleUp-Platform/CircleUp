package com.circleup.chat.client;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;

class FriendshipClientConfigurationTest {

	private final ApplicationContextRunner contextRunner = new ApplicationContextRunner()
			.withUserConfiguration(FriendshipClientConfiguration.class)
			.withPropertyValues("circleup.user-service.grpc.enabled=false");

	@Test
	void registersFailClosedClientWhenGrpcIsDisabled() {
		contextRunner.run(context -> {
			assertThat(context).hasSingleBean(FriendshipClient.class);
			assertThat(context.getBean(FriendshipClient.class)).isInstanceOf(FailClosedFriendshipClient.class);
		});
	}

	@Configuration(proxyBeanMethods = false)
	@Import({GrpcFriendshipClient.class, FailClosedFriendshipClient.class})
	static class FriendshipClientConfiguration {
	}
}
