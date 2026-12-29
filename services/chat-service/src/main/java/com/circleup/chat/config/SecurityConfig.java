package com.circleup.chat.config;

import com.circleup.chat.security.JwtAuthenticationFilter;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.Map;

@Configuration
@EnableWebSecurity
@EnableConfigurationProperties({
		JwtProperties.class,
		ChatProperties.class,
		ChatProperties.GroupServiceProperties.class,
		ChatProperties.UserServiceProperties.class
})
public class SecurityConfig {

	private final JwtAuthenticationFilter jwtAuthenticationFilter;
	private final ObjectMapper objectMapper;

	public SecurityConfig(JwtAuthenticationFilter jwtAuthenticationFilter, ObjectMapper objectMapper) {
		this.jwtAuthenticationFilter = jwtAuthenticationFilter;
		this.objectMapper = objectMapper;
	}

	@Bean
	public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
		return http
				.csrf(csrf -> csrf.ignoringRequestMatchers(request -> {
					String authorization = request.getHeader(HttpHeaders.AUTHORIZATION);
					return authorization != null && authorization.startsWith("Bearer ");
				}))
				.httpBasic(httpBasic -> httpBasic.disable())
				.formLogin(formLogin -> formLogin.disable())
				.sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
				.exceptionHandling(ex -> ex
						.authenticationEntryPoint((request, response, authException) -> {
							Object errorAttr = request.getAttribute(JwtAuthenticationFilter.AUTH_ERROR_CODE_ATTRIBUTE);
							HttpStatus status = HttpStatus.UNAUTHORIZED;
							String code = JwtAuthenticationFilter.ERROR_CODE_UNAUTHORIZED;
							String message = "Authentication is required to access this resource.";
							if (JwtAuthenticationFilter.ERROR_CODE_TOKEN_EXPIRED.equals(errorAttr)) {
								code = JwtAuthenticationFilter.ERROR_CODE_TOKEN_EXPIRED;
								message = "Access token has expired.";
							} else if (JwtAuthenticationFilter.ERROR_CODE_TOKEN_REVOKED.equals(errorAttr)) {
								code = JwtAuthenticationFilter.ERROR_CODE_TOKEN_REVOKED;
								message = "Access token has been revoked.";
							} else if (JwtAuthenticationFilter.ERROR_CODE_INVALID_TOKEN.equals(errorAttr)) {
								code = JwtAuthenticationFilter.ERROR_CODE_INVALID_TOKEN;
								message = "Invalid authentication token.";
							} else if (JwtAuthenticationFilter.ERROR_CODE_REVOCATION_UNAVAILABLE.equals(errorAttr)) {
								status = HttpStatus.SERVICE_UNAVAILABLE;
								code = JwtAuthenticationFilter.ERROR_CODE_REVOCATION_UNAVAILABLE;
								message = "Authentication verification is temporarily unavailable.";
							}
							writeJsonError(response, status, code, message, request.getRequestURI());
						})
						.accessDeniedHandler((request, response, accessDeniedException) ->
								writeJsonError(response, HttpStatus.FORBIDDEN, "FORBIDDEN",
										"You do not have permission to access this resource.", request.getRequestURI()))
				)
				.authorizeHttpRequests(auth -> auth
						.requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
						.requestMatchers(WebSocketConfig.WS_ENDPOINT).permitAll()
						.anyRequest().authenticated()
				)
				.addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
				.build();
	}

	private void writeJsonError(
			HttpServletResponse response, HttpStatus status, String code, String message, String path
	) throws IOException {
		response.setStatus(status.value());
		response.setContentType(MediaType.APPLICATION_JSON_VALUE);
		objectMapper.writeValue(response.getWriter(), Map.of(
				"timestamp", Instant.now().toString(),
				"status", status.value(),
				"error", status.getReasonPhrase(),
				"code", code,
				"message", message,
				"path", path,
				"details", List.of()
		));
	}
}
