package com.circleup.chat.client;

import com.circleup.chat.config.ChatProperties;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Component
public class HttpGroupMembershipClient implements GroupMembershipClient {

	private final RestClient restClient;

	@Autowired
	public HttpGroupMembershipClient(ChatProperties.GroupServiceProperties properties) {
		SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
		factory.setConnectTimeout(Math.toIntExact(properties.getConnectTimeout().toMillis()));
		factory.setReadTimeout(Math.toIntExact(properties.getReadTimeout().toMillis()));
		String baseUrl = properties.getBaseUrl().trim().replaceAll("/+$", "");
		this.restClient = RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
	}

	HttpGroupMembershipClient(RestClient restClient) {
		this.restClient = Objects.requireNonNull(restClient);
	}

	@Override
	public boolean isGroupMember(UUID groupId, UUID userId) {
		String auth = currentAuthorizationHeader();
		return verify(groupId, userId, auth);
	}

	@Override
	public boolean isGroupMember(UUID groupId, UUID userId, String authorizationHeader) {
		if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
			throw new InsufficientAuthenticationException("Bearer Authorization header is required.");
		}
		return verify(groupId, userId, authorizationHeader);
	}

	private boolean verify(UUID groupId, UUID userId, String auth) {
		try {
			GroupPayload group = restClient.get()
					.uri("/api/groups/{groupId}", groupId)
					.headers(h -> {
						if (auth != null && !auth.isBlank()) {
							h.set(HttpHeaders.AUTHORIZATION, auth);
						}
					})
					.retrieve()
					.body(GroupPayload.class);
			if (group == null || group.members() == null) {
				throw new ServiceUnavailableException("Incomplete membership response from Group Service.");
			}
			return group.members().stream()
					.filter(Objects::nonNull)
					.map(MemberPayload::userId)
					.filter(id -> id != null && !id.isBlank())
					.anyMatch(id -> {
						try { return userId.equals(UUID.fromString(id.trim())); }
						catch (IllegalArgumentException e) { return false; }
					});
		} catch (HttpClientErrorException.Forbidden | HttpClientErrorException.NotFound ex) {
			return false;
		} catch (HttpClientErrorException.Unauthorized ex) {
			throw new InsufficientAuthenticationException("Group Service rejected authentication.", ex);
		} catch (RestClientException ex) {
			throw new ServiceUnavailableException("Group membership verification is unavailable.", ex);
		}
	}

	private static String currentAuthorizationHeader() {
		RequestAttributes attrs = RequestContextHolder.getRequestAttributes();
		if (attrs instanceof ServletRequestAttributes servletAttrs) {
			HttpServletRequest req = servletAttrs.getRequest();
			return req.getHeader(HttpHeaders.AUTHORIZATION);
		}
		return null;
	}

	@JsonIgnoreProperties(ignoreUnknown = true)
	record GroupPayload(String groupId, List<MemberPayload> members) {}

	@JsonIgnoreProperties(ignoreUnknown = true)
	record MemberPayload(String userId, String role) {}

	public static class ServiceUnavailableException extends RuntimeException {
		public ServiceUnavailableException(String message) { super(message); }
		public ServiceUnavailableException(String message, Throwable cause) { super(message, cause); }
	}
}
