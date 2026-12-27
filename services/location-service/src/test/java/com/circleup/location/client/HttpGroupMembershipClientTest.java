package com.circleup.location.client;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class HttpGroupMembershipClientTest {

	@Test
	void returnsTrueWhenUserIsInMembersListAndFalseOtherwise() {
		RestClient.Builder builder = RestClient.builder().baseUrl("http://circleup-group:8083");
		MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
		HttpGroupMembershipClient client = new HttpGroupMembershipClient(builder.build());

		UUID groupId = UUID.randomUUID();
		UUID memberId = UUID.randomUUID();
		UUID outsiderId = UUID.randomUUID();

		String body = """
				{"groupId":"%s","members":[{"userId":"%s","role":"MEMBER"}]}
				""".formatted(groupId, memberId);

		server.expect(requestTo("http://circleup-group:8083/api/groups/" + groupId))
				.andExpect(method(HttpMethod.GET))
				.andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
		server.expect(requestTo("http://circleup-group:8083/api/groups/" + groupId))
				.andExpect(method(HttpMethod.GET))
				.andRespond(withSuccess(body, MediaType.APPLICATION_JSON));

		assertTrue(client.isGroupMember(groupId, memberId));
		assertFalse(client.isGroupMember(groupId, outsiderId));
		server.verify();
	}

	@Test
	void failsClosedOnServerErrorsAndMaps401And403Correctly() {
		RestClient.Builder builder = RestClient.builder().baseUrl("http://circleup-group:8083");
		MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
		HttpGroupMembershipClient client = new HttpGroupMembershipClient(builder.build());

		UUID groupId = UUID.randomUUID();
		UUID userId = UUID.randomUUID();

		server.expect(requestTo("http://circleup-group:8083/api/groups/" + groupId))
				.andRespond(withStatus(HttpStatus.FORBIDDEN));
		server.expect(requestTo("http://circleup-group:8083/api/groups/" + groupId))
				.andRespond(withStatus(HttpStatus.UNAUTHORIZED));
		server.expect(requestTo("http://circleup-group:8083/api/groups/" + groupId))
				.andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE));

		assertFalse(client.isGroupMember(groupId, userId));
		assertThrows(InsufficientAuthenticationException.class, () -> client.isGroupMember(groupId, userId));
		assertThrows(GroupMembershipUnavailableException.class, () -> client.isGroupMember(groupId, userId));
		server.verify();
	}

	@Test
	void explicitAuthorizationHeaderIsForwardedWithoutRequestContext() {
		RestClient.Builder builder = RestClient.builder().baseUrl("http://circleup-group:8083");
		MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
		HttpGroupMembershipClient client = new HttpGroupMembershipClient(builder.build());

		UUID groupId = UUID.randomUUID();
		UUID memberId = UUID.randomUUID();
		String body = """
				{"groupId":"%s","members":[{"userId":"%s","role":"MEMBER"}]}
				""".formatted(groupId, memberId);

		server.expect(requestTo("http://circleup-group:8083/api/groups/" + groupId))
				.andExpect(method(HttpMethod.GET))
				.andExpect(org.springframework.test.web.client.match.MockRestRequestMatchers.header("Authorization", "Bearer valid-test-token"))
				.andRespond(withSuccess(body, MediaType.APPLICATION_JSON));

		assertTrue(client.isGroupMember(groupId, memberId, "Bearer valid-test-token"));
		assertThrows(InsufficientAuthenticationException.class, () -> client.isGroupMember(groupId, memberId, null));
		assertThrows(InsufficientAuthenticationException.class, () -> client.isGroupMember(groupId, memberId, "   "));
		assertThrows(InsufficientAuthenticationException.class, () -> client.isGroupMember(groupId, memberId, "Basic abc"));
		server.verify();
	}
}
