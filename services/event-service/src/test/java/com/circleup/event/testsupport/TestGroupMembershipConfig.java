package com.circleup.event.testsupport;

import java.util.List;
import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

import com.circleup.event.client.GroupMembershipClient;

/**
 * Provides a test-only fail-closed {@link GroupMembershipClient} for the {@code test} profile
 * when gRPC+mTLS transport is disabled in {@code application-test.properties}.
 * Tests that supply their own {@code @MockitoBean GroupMembershipClient} override this bean.
 * Never loaded in production profiles.
 */
@Configuration
@Profile("test")
public class TestGroupMembershipConfig {

    @Bean
    @ConditionalOnMissingBean(GroupMembershipClient.class)
    GroupMembershipClient testGroupMembershipClient() {
        return new GroupMembershipClient() {
            @Override
            public boolean isGroupMember(UUID groupId, UUID userId) {
                return false;
            }

            @Override
            public boolean isGroupOwner(UUID groupId, UUID userId) {
                return false;
            }

            @Override
            public List<UUID> listGroupMemberIds(UUID groupId, UUID actorUserId) {
                return List.of();
            }
        };
    }
}
