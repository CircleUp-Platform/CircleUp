package com.circleup.media.controller;

import com.circleup.media.client.GroupMembershipClient;
import com.circleup.media.config.JwtProperties;
import com.circleup.media.entity.Media;
import com.circleup.media.entity.MediaType;
import com.circleup.media.entity.UploadStatus;
import com.circleup.media.repository.AlbumRepository;
import com.circleup.media.repository.MediaRepository;
import com.circleup.media.security.AccessTokenVersionStore;
import com.circleup.media.storage.MediaStorageClient;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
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

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ActiveProfiles("test")
class AdminMediaControllerTest {

	@Autowired
	private WebApplicationContext context;

	@Autowired
	private MediaRepository mediaRepository;

	@Autowired
	private AlbumRepository albumRepository;

	@Autowired
	private JwtProperties jwtProperties;

	@MockitoBean
	private AccessTokenVersionStore tokenVersionStore;

	@MockitoBean
	private GroupMembershipClient groupMembershipClient;

	@MockitoBean
	private MediaStorageClient mediaStorageClient;

	private MockMvc mockMvc;

	@BeforeEach
	void setUp() {
		mockMvc = MockMvcBuilders.webAppContextSetup(context)
				.apply(springSecurity())
				.build();
		when(tokenVersionStore.validateTokenVersion(any(UUID.class), anyLong()))
				.thenReturn(AccessTokenVersionStore.ValidationStatus.VALID);
		mediaRepository.deleteAll();
		albumRepository.deleteAll();
	}

	private String issueToken(UUID userId, List<String> roles) {
		SecretKey key = Keys.hmacShaKeyFor(jwtProperties.getSecret().getBytes(StandardCharsets.UTF_8));
		Instant now = Instant.now();
		return Jwts.builder()
				.id(UUID.randomUUID().toString())
				.issuer(jwtProperties.getIssuer())
				.subject(userId.toString())
				.claim("tokenType", "ACCESS")
				.claim("roles", roles)
				.claim("ver", 1L)
				.issuedAt(Date.from(now))
				.expiration(Date.from(now.plusSeconds(900)))
				.signWith(key, Jwts.SIG.HS256)
				.compact();
	}

	private Media saveMedia(
			UUID groupId,
			UUID uploaderId,
			MediaType mediaType,
			UploadStatus status,
			String filename,
			String caption,
			long sizeBytes,
			Instant createdAt
	) {
		Media media = new Media();
		media.setGroupId(groupId);
		media.setUploadedBy(uploaderId);
		media.setMediaType(mediaType);
		media.setOriginalFilename(filename);
		media.setContentType(mediaType == MediaType.IMAGE ? "image/png" : "video/mp4");
		media.setFileSizeBytes(sizeBytes);
		media.setStorageBucket("circleup-private-bucket");
		media.setStorageKey("groups/" + groupId + "/" + UUID.randomUUID() + "-" + filename);
		media.setUploadStatus(status);
		media.setCaption(caption);
		media.setCreatedAt(createdAt);
		media.setUpdatedAt(createdAt);
		return mediaRepository.saveAndFlush(media);
	}

	@Test
	void unauthenticatedReturns401AndRoleUserReturns403() throws Exception {
		String memberToken = issueToken(UUID.randomUUID(), List.of("ROLE_USER"));

		mockMvc.perform(get("/api/media/admin"))
				.andExpect(status().isUnauthorized());
		mockMvc.perform(get("/api/media/admin/summary"))
				.andExpect(status().isUnauthorized());
		mockMvc.perform(get("/api/media/admin/" + UUID.randomUUID()))
				.andExpect(status().isUnauthorized());

		mockMvc.perform(get("/api/media/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
				.andExpect(status().isForbidden());
		mockMvc.perform(get("/api/media/admin/summary")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
				.andExpect(status().isForbidden());
		mockMvc.perform(get("/api/media/admin/" + UUID.randomUUID())
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
				.andExpect(status().isForbidden());
	}

	@Test
	void adminCanListFilterPaginateInspectAndSummarizeAcrossGroupsWithoutLeakage() throws Exception {
		String adminToken = issueToken(UUID.randomUUID(), List.of("ROLE_ADMIN"));

		UUID groupA = UUID.randomUUID();
		UUID groupB = UUID.randomUUID();
		UUID user1 = UUID.randomUUID();
		UUID user2 = UUID.randomUUID();
		Instant t1 = Instant.parse("2026-12-20T10:00:00Z");
		Instant t2 = Instant.parse("2026-12-21T10:00:00Z");
		Instant t3 = Instant.parse("2026-12-22T10:00:00Z");

		Media m1 = saveMedia(groupA, user1, MediaType.IMAGE, UploadStatus.READY, "ooty-sunset.png", "Hill view", 1000L, t1);
		Media m2 = saveMedia(groupB, user2, MediaType.VIDEO, UploadStatus.PENDING, "trip-clip.mp4", "Goa vlog", 5000L, t2);
		saveMedia(groupA, user1, MediaType.IMAGE, UploadStatus.FAILED, "broken.png", "Retry failed", 2000L, t3);

		// Paginated list across all groups + no storage fields leaked
		mockMvc.perform(get("/api/media/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("page", "0")
						.param("size", "2")
						.param("sort", "desc"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.items", hasSize(2)))
				.andExpect(jsonPath("$.totalElements").value(3))
				.andExpect(jsonPath("$.hasNext").value(true))
				.andExpect(jsonPath("$.hasPrevious").value(false))
				.andExpect(jsonPath("$.items[0].storageBucket").doesNotExist())
				.andExpect(jsonPath("$.items[0].storageKey").doesNotExist())
				.andExpect(jsonPath("$.items[0].downloadUrl").doesNotExist());

		// Filter by groupId, uploadedBy, mediaType, uploadStatus, search (caption), and date range
		mockMvc.perform(get("/api/media/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("groupId", groupA.toString())
						.param("uploadedBy", user1.toString())
						.param("mediaType", "IMAGE")
						.param("uploadStatus", "READY")
						.param("search", "hill")
						.param("from", "2026-12-19T00:00:00Z")
						.param("to", "2026-12-21T00:00:00Z"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.items", hasSize(1)))
				.andExpect(jsonPath("$.items[0].id").value(m1.getId().toString()));

		// Detail view without membership and without storage/URL leakage
		mockMvc.perform(get("/api/media/admin/" + m2.getId())
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(m2.getId().toString()))
				.andExpect(jsonPath("$.originalFilename").value("trip-clip.mp4"))
				.andExpect(jsonPath("$.storageBucket").doesNotExist())
				.andExpect(jsonPath("$.storageKey").doesNotExist())
				.andExpect(jsonPath("$.downloadUrl").doesNotExist());

		// Missing -> 404
		mockMvc.perform(get("/api/media/admin/" + UUID.randomUUID())
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
				.andExpect(status().isNotFound());

		// Invalid UUID, filter, and date range -> 400
		mockMvc.perform(get("/api/media/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("groupId", "not-a-uuid"))
				.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/media/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("mediaType", "AUDIO"))
				.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/media/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("uploadStatus", "DELETED"))
				.andExpect(status().isBadRequest());
		mockMvc.perform(get("/api/media/admin")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
						.param("from", "2026-12-25T00:00:00Z")
						.param("to", "2026-12-20T00:00:00Z"))
				.andExpect(status().isBadRequest());

		// Aggregate summary
		mockMvc.perform(get("/api/media/admin/summary")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.totalItems").value(3))
				.andExpect(jsonPath("$.readyItems").value(1))
				.andExpect(jsonPath("$.pendingItems").value(1))
				.andExpect(jsonPath("$.failedItems").value(1))
				.andExpect(jsonPath("$.imageCount").value(2))
				.andExpect(jsonPath("$.videoCount").value(1))
				.andExpect(jsonPath("$.totalStorageBytes").value(8000));

		// Confirm zero calls to GroupMembershipClient and MediaStorageClient
		verifyNoInteractions(groupMembershipClient);
		verifyNoInteractions(mediaStorageClient);
	}
}
