package com.circleup.location.security;

import com.circleup.location.config.JwtProperties;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JwtValidationServiceTest {

	private static final String SECRET = "circleup-test-only-signing-secret-key-minimum-32-bytes";
	private static final String ISSUER = "circleup-auth-service-test";
	private static final Instant FIXED_NOW = Instant.parse("2026-12-23T05:00:00Z");

	private JwtValidationService service;
	private SecretKey key;

	@BeforeEach
	void setUp() {
		JwtProperties props = new JwtProperties();
		props.setSecret(SECRET);
		props.setIssuer(ISSUER);
		service = new JwtValidationService(props, Clock.fixed(FIXED_NOW, ZoneOffset.UTC));
		key = Keys.hmacShaKeyFor(SECRET.getBytes(StandardCharsets.UTF_8));
	}

	@Test
	void validatesWellFormedAccessTokenAndExtractsClaims() {
		UUID userId = UUID.randomUUID();
		String token = Jwts.builder()
				.subject(userId.toString())
				.issuer(ISSUER)
				.claim("tokenType", "ACCESS")
				.claim("ver", 2)
				.claim("roles", List.of("ROLE_USER"))
				.issuedAt(Date.from(FIXED_NOW.minusSeconds(60)))
				.expiration(Date.from(FIXED_NOW.plusSeconds(300)))
				.signWith(key, Jwts.SIG.HS256)
				.compact();

		Jwt claims = service.parseAndValidateToken(token);
		assertEquals(userId, service.extractUserId(claims));
		assertEquals(2L, JwtValidationService.extractTokenVersion(claims));
		assertEquals(List.of("ROLE_USER"), service.extractRoles(claims));
		assertTrue(service.isTokenValid(token));
	}

	@Test
	void rejectsExpiredAndWrongSignatureTokens() {
		String expired = Jwts.builder()
				.subject(UUID.randomUUID().toString())
				.issuer(ISSUER)
				.claim("tokenType", "ACCESS")
				.claim("ver", 0)
				.expiration(Date.from(FIXED_NOW.minusSeconds(5)))
				.signWith(key, Jwts.SIG.HS256)
				.compact();
		assertThrows(JwtValidationService.ExpiredTokenException.class, () -> service.parseAndValidateToken(expired));
		assertFalse(service.isTokenValid(expired));

		SecretKey otherKey = Keys.hmacShaKeyFor("another-secret-key-at-least-32-bytes-long!".getBytes(StandardCharsets.UTF_8));
		String wrongSig = Jwts.builder()
				.subject(UUID.randomUUID().toString())
				.issuer(ISSUER)
				.claim("tokenType", "ACCESS")
				.claim("ver", 0)
				.expiration(Date.from(FIXED_NOW.plusSeconds(300)))
				.signWith(otherKey, Jwts.SIG.HS256)
				.compact();
		assertThrows(BadJwtException.class, () -> service.parseAndValidateToken(wrongSig));
	}

	@Test
	void rejectsNonAccessTokenAndInvalidVersionOrSubject() {
		String refresh = Jwts.builder()
				.subject(UUID.randomUUID().toString())
				.issuer(ISSUER)
				.claim("tokenType", "REFRESH")
				.claim("ver", 0)
				.expiration(Date.from(FIXED_NOW.plusSeconds(300)))
				.signWith(key, Jwts.SIG.HS256)
				.compact();
		assertFalse(service.isTokenValid(refresh));

		String badSub = Jwts.builder()
				.subject("not-a-uuid")
				.issuer(ISSUER)
				.claim("tokenType", "ACCESS")
				.claim("ver", 0)
				.expiration(Date.from(FIXED_NOW.plusSeconds(300)))
				.signWith(key, Jwts.SIG.HS256)
				.compact();
		assertFalse(service.isTokenValid(badSub));

		String fractionalVer = Jwts.builder()
				.subject(UUID.randomUUID().toString())
				.issuer(ISSUER)
				.claim("tokenType", "ACCESS")
				.claim("ver", 1.5)
				.expiration(Date.from(FIXED_NOW.plusSeconds(300)))
				.signWith(key, Jwts.SIG.HS256)
				.compact();
		Jwt claims = service.parseAndValidateToken(fractionalVer);
		assertNull(JwtValidationService.extractTokenVersion(claims));
		assertFalse(service.isTokenValid(fractionalVer));
	}
}
