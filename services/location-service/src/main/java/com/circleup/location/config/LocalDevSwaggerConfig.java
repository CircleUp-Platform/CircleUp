package com.circleup.location.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;

/**
 * Permits Swagger UI and OpenAPI endpoints exclusively when the local-dev profile is active.
 */
@Configuration
@Profile("local-dev")
public class LocalDevSwaggerConfig {

	@Bean
	@Order(1)
	public SecurityFilterChain localDevSwaggerSecurityFilterChain(HttpSecurity http) throws Exception {
		return http
				.securityMatcher("/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**")
				.csrf(AbstractHttpConfigurer::disable)
				.httpBasic(AbstractHttpConfigurer::disable)
				.formLogin(AbstractHttpConfigurer::disable)
				.sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
				.authorizeHttpRequests(auth -> auth.anyRequest().permitAll())
				.build();
	}
}
