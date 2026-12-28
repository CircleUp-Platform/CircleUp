package com.circleup.chat.client;

import com.circleup.chat.config.ChatProperties;
import com.circleup.chat.dto.ChatDtos.UserSearchResult;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.List;
import java.util.Objects;

@Component
public class HttpUserDirectoryClient {

	private final RestClient restClient;

	@Autowired
	public HttpUserDirectoryClient(ChatProperties.UserServiceProperties properties) {
		SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
		factory.setConnectTimeout(Math.toIntExact(properties.getConnectTimeout().toMillis()));
		factory.setReadTimeout(Math.toIntExact(properties.getReadTimeout().toMillis()));
		String baseUrl = properties.getBaseUrl().trim().replaceAll("/+$", "");
		this.restClient = RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
	}

	HttpUserDirectoryClient(RestClient restClient) {
		this.restClient = Objects.requireNonNull(restClient);
	}

	public List<UserSearchResult> searchUsers(String query, int limit) {
		String auth = currentAuthorizationHeader();
		try {
			List<UserSearchResult> results = restClient.get()
					.uri(uriBuilder -> uriBuilder
							.path("/api/users/search")
							.queryParam("q", query)
							.queryParam("limit", limit)
							.build())
					.headers(h -> {
						if (auth != null && !auth.isBlank()) {
							h.set(HttpHeaders.AUTHORIZATION, auth);
						}
					})
					.retrieve()
					.body(new ParameterizedTypeReference<>() {});
			return results != null ? results : List.of();
		} catch (RestClientException ex) {
			throw new HttpGroupMembershipClient.ServiceUnavailableException("User search is temporarily unavailable.", ex);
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
}
