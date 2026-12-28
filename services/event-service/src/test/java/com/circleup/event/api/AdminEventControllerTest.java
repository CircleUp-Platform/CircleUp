package com.circleup.event.api;

import com.circleup.event.client.GroupMembershipClient;
import com.circleup.event.config.JwtProperties;
import com.circleup.event.domain.Event;
import com.circleup.event.domain.EventRsvp;
import com.circleup.event.domain.RsvpStatus;
import com.circleup.event.repository.EventRepository;
import com.circleup.event.repository.EventRsvpRepository;
import com.circleup.event.security.TestJwtHelper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class AdminEventControllerTest {

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private EventRepository eventRepository;

    @Autowired
    private EventRsvpRepository eventRsvpRepository;

    @Autowired
    private JwtProperties jwtProperties;

    @Autowired
    private StringRedisTemplate redisTemplate;

    @MockitoBean
    private GroupMembershipClient groupMembershipClient;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context)
                .apply(springSecurity())
                .build();
        eventRsvpRepository.deleteAll();
        eventRepository.deleteAll();
    }

    private String issueToken(UUID userId, List<String> roles) {
        redisTemplate.opsForValue().set("circleup:auth:tv:" + userId, "1", Duration.ofMinutes(10));
        Instant now = Instant.now();
        return TestJwtHelper.buildToken(
                jwtProperties.getSecret(),
                jwtProperties.getIssuer(),
                userId.toString(),
                "ACCESS",
                roles,
                1L,
                now,
                now.plusSeconds(900)
        );
    }

    private Event saveEvent(UUID groupId, UUID creatorId, String title, OffsetDateTime startTime, boolean cancelled) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        Event event = new Event(
                UUID.randomUUID(),
                groupId,
                title,
                "Details for " + title,
                "Room A",
                startTime,
                startTime.plusHours(2),
                null,
                50,
                creatorId,
                now,
                now
        );
        if (cancelled) {
            event.cancel();
        }
        return eventRepository.saveAndFlush(event);
    }

    private void addRsvp(UUID eventId, UUID userId, RsvpStatus status) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        eventRsvpRepository.saveAndFlush(new EventRsvp(UUID.randomUUID(), eventId, userId, status, now, now));
    }

    @Test
    void unauthenticatedReturns401AndRoleUserReturns403() throws Exception {
        String memberToken = issueToken(UUID.randomUUID(), List.of("ROLE_USER"));

        mockMvc.perform(get("/api/events/admin"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/events/admin/summary"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/events/admin/" + UUID.randomUUID()))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/events/admin")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/events/admin/summary")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/events/admin/" + UUID.randomUUID())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
                .andExpect(status().isForbidden());
    }

    @Test
    void adminCanListFilterPaginateInspectAndSummarizeEventsWithoutMembership() throws Exception {
        String adminToken = issueToken(UUID.randomUUID(), List.of("ROLE_ADMIN"));

        UUID groupA = UUID.randomUUID();
        UUID groupB = UUID.randomUUID();
        UUID creator = UUID.randomUUID();
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);

        Event upcomingA = saveEvent(groupA, creator, "Ooty Meetup", now.plusDays(3), false);
        Event cancelledA = saveEvent(groupA, creator, "Old Sync", now.plusDays(5), true);
        Event pastB = saveEvent(groupB, creator, "Past Kickoff", now.minusDays(2), false);

        addRsvp(upcomingA.getId(), UUID.randomUUID(), RsvpStatus.GOING);
        addRsvp(upcomingA.getId(), UUID.randomUUID(), RsvpStatus.GOING);
        addRsvp(upcomingA.getId(), UUID.randomUUID(), RsvpStatus.MAYBE);
        addRsvp(upcomingA.getId(), UUID.randomUUID(), RsvpStatus.NOT_GOING);

        // Paginated list across all groups without membership
        mockMvc.perform(get("/api/events/admin")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("page", "0")
                        .param("size", "2")
                        .param("sort", "desc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(2)))
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.hasNext").value(true))
                .andExpect(jsonPath("$.hasPrevious").value(false));

        // Filter by groupId + status + search
        mockMvc.perform(get("/api/events/admin")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("groupId", groupA.toString())
                        .param("status", "CANCELLED")
                        .param("search", "sync"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(1)))
                .andExpect(jsonPath("$.items[0].id").value(cancelledA.getId().toString()));

        // Date range filter
        mockMvc.perform(get("/api/events/admin")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("from", now.minusDays(5).toInstant().toString())
                        .param("to", now.toInstant().toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(1)))
                .andExpect(jsonPath("$.items[0].id").value(pastB.getId().toString()));

        // Detail with aggregate RSVP summary (no individual user IDs)
        mockMvc.perform(get("/api/events/admin/" + upcomingA.getId())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(upcomingA.getId().toString()))
                .andExpect(jsonPath("$.rsvpSummary.goingCount").value(2))
                .andExpect(jsonPath("$.rsvpSummary.maybeCount").value(1))
                .andExpect(jsonPath("$.rsvpSummary.notGoingCount").value(1))
                .andExpect(jsonPath("$.rsvpSummary.totalCount").value(4))
                .andExpect(jsonPath("$.rsvps").doesNotExist());

        // Missing event -> 404
        mockMvc.perform(get("/api/events/admin/" + UUID.randomUUID())
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isNotFound());

        // Invalid status filter -> 400
        mockMvc.perform(get("/api/events/admin")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .param("status", "INVALID"))
                .andExpect(status().isBadRequest());

        // Summary counts
        mockMvc.perform(get("/api/events/admin/summary")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalEvents").value(3))
                .andExpect(jsonPath("$.upcomingEvents").value(1))
                .andExpect(jsonPath("$.cancelledEvents").value(1));

        // Verify zero calls to GroupMembershipClient
        verifyNoInteractions(groupMembershipClient);
    }
}
