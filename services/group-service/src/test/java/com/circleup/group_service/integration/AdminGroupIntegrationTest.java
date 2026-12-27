package com.circleup.group_service.integration;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import javax.crypto.SecretKey;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import com.circleup.group_service.entity.Group;
import com.circleup.group_service.entity.GroupMembership;
import com.circleup.group_service.repository.GroupMembershipRepository;
import com.circleup.group_service.repository.GroupRepository;
import com.circleup.group_service.security.AccessTokenVersionStore;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;

@SpringBootTest
@ActiveProfiles("test")
class AdminGroupIntegrationTest {

    private static final String TEST_SECRET = "test-group-service-jwt-secret-key-at-least-32-bytes-long";
    private static final SecretKey TEST_KEY = Keys.hmacShaKeyFor(TEST_SECRET.getBytes(StandardCharsets.UTF_8));
    private static final String ISSUER = "circleup-auth-service";

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private GroupRepository groupRepository;

    @Autowired
    private GroupMembershipRepository membershipRepository;

    @MockitoBean
    private AccessTokenVersionStore tokenVersionStore;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        reset(tokenVersionStore);
        membershipRepository.deleteAll();
        groupRepository.deleteAll();
        mockMvc = MockMvcBuilders.webAppContextSetup(context)
                .apply(springSecurity())
                .build();
    }

    private String signToken(String subject, List<String> roles) {
        Instant exp = Instant.now().plusSeconds(900);
        when(tokenVersionStore.validateTokenVersion(eq(UUID.fromString(subject)), anyLong()))
                .thenReturn(AccessTokenVersionStore.ValidationStatus.VALID);
        return Jwts.builder()
                .id(UUID.randomUUID().toString())
                .issuer(ISSUER)
                .subject(subject)
                .claim("tokenType", "ACCESS")
                .claim("roles", roles)
                .claim("ver", 1L)
                .issuedAt(Date.from(exp.minusSeconds(900)))
                .expiration(Date.from(exp))
                .signWith(TEST_KEY, Jwts.SIG.HS256)
                .compact();
    }

    private Group saveGroup(String id, String name, String creatorId, String status, Instant createdAt) {
        Group group = new Group();
        group.setGroupId(id);
        group.setName(name);
        group.setDescription("Description for " + name);
        group.setCreatedByUserId(creatorId);
        group.setStatus(status);
        group.setCreatedAt(createdAt);
        group.setUpdatedAt(createdAt);
        if ("ARCHIVED".equals(status)) {
            group.setArchivedAt(createdAt.plusSeconds(60));
        }
        return groupRepository.saveAndFlush(group);
    }

    private void addMember(String groupId, String userId, String role, Instant createdAt) {
        GroupMembership membership = new GroupMembership();
        membership.setMembershipId(UUID.randomUUID().toString());
        membership.setGroupId(groupId);
        membership.setUserId(userId);
        membership.setRole(role);
        membership.setCreatedAt(createdAt);
        membershipRepository.saveAndFlush(membership);
    }

    @Test
    void unauthenticatedReturns401AndRoleUserReturns403() throws Exception {
        String memberId = UUID.randomUUID().toString();
        String memberToken = signToken(memberId, List.of("ROLE_USER"));

        mockMvc.perform(get("/api/groups/admin"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/groups/admin/summary"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/groups/admin/some-id"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/groups/admin")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/groups/admin/summary")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/groups/admin/some-id")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
                .andExpect(status().isForbidden());
    }

    @Test
    void adminCanListSearchFilterPaginateInspectAndSummarizeGroupsWithoutMembership() throws Exception {
        String adminId = UUID.randomUUID().toString();
        String adminToken = signToken(adminId, List.of("ROLE_ADMIN"));

        String ownerA = UUID.randomUUID().toString();
        String ownerB = UUID.randomUUID().toString();
        String memberC = UUID.randomUUID().toString();

        String g1 = UUID.randomUUID().toString();
        String g2 = UUID.randomUUID().toString();
        String g3 = UUID.randomUUID().toString();

        saveGroup(g1, "Ooty Trip", ownerA, "ACTIVE", Instant.parse("2026-12-20T10:00:00Z"));
        saveGroup(g2, "Goa Weekend", ownerB, "ACTIVE", Instant.parse("2026-12-21T10:00:00Z"));
        saveGroup(g3, "Old Trip", ownerA, "ARCHIVED", Instant.parse("2026-12-19T10:00:00Z"));

        addMember(g1, ownerA, "OWNER", Instant.parse("2026-12-20T10:00:00Z"));
        addMember(g1, memberC, "MEMBER", Instant.parse("2026-12-20T10:05:00Z"));
        addMember(g2, ownerB, "OWNER", Instant.parse("2026-12-21T10:00:00Z"));

        // Paginated list across all groups admin does NOT belong to
        mockMvc.perform(get("/api/groups/admin")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("page", "0")
                        .param("size", "2")
                        .param("sort", "desc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(2)))
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.hasNext").value(true))
                .andExpect(jsonPath("$.hasPrevious").value(false))
                .andExpect(jsonPath("$.items[0].name").value("Goa Weekend"))
                .andExpect(jsonPath("$.items[0].memberCount").value(1))
                .andExpect(jsonPath("$.items[1].name").value("Ooty Trip"))
                .andExpect(jsonPath("$.items[1].memberCount").value(2));

        // Search by name + status filter
        mockMvc.perform(get("/api/groups/admin")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("search", "trip")
                        .param("status", "ARCHIVED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(1)))
                .andExpect(jsonPath("$.items[0].groupId").value(g3))
                .andExpect(jsonPath("$.items[0].status").value("ARCHIVED"));

        // Detail view without membership
        mockMvc.perform(get("/api/groups/admin/" + g1)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.groupId").value(g1))
                .andExpect(jsonPath("$.name").value("Ooty Trip"))
                .andExpect(jsonPath("$.members", hasSize(2)));

        // Nonexistent group -> 404
        mockMvc.perform(get("/api/groups/admin/" + UUID.randomUUID())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("GROUP_NOT_FOUND"));

        // Invalid status filter -> 400
        mockMvc.perform(get("/api/groups/admin")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("status", "INVALID"))
                .andExpect(status().isBadRequest());

        // Aggregate summary
        mockMvc.perform(get("/api/groups/admin/summary")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalGroups").value(3))
                .andExpect(jsonPath("$.activeGroups").value(2))
                .andExpect(jsonPath("$.archivedGroups").value(1));
    }
}
