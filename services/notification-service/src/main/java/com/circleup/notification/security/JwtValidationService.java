package com.circleup.notification.security;

import com.circleup.notification.config.JwtProperties;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.time.Clock;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * Validates incoming HS256 JWT access tokens issued by Auth Service.
 * Strictly enforces HS256 algorithm, mandatory expiration (exp), issuer,
 * ACCESS token type, UUID subject, and non-negative integral token version.
 */
@Service
public class JwtValidationService {

	public static final String EXPECTED_ALGORITHM = "HS256";
	public static final String CLAIM_ROLES = "roles";
	public static final String CLAIM_TOKEN_TYPE = "tokenType";
	public static final String CLAIM_TOKEN_VERSION = "ver";
	public static final String TOKEN_TYPE_ACCESS = "ACCESS";

	private final JwtProperties jwtProperties;
	private final MACVerifier verifier;
	private final Clock clock;

	@Autowired
	public JwtValidationService(JwtProperties jwtProperties) {
		this(jwtProperties, Clock.systemUTC());
	}

	public JwtValidationService(JwtProperties jwtProperties, Clock clock) {
		this.jwtProperties = Objects.requireNonNull(jwtProperties, "jwtProperties must not be null");
		this.clock = Objects.requireNonNull(clock, "clock must not be null");
		this.jwtProperties.validate();
		try {
			this.verifier = new MACVerifier(jwtProperties.getSecret().getBytes(StandardCharsets.UTF_8));
		} catch (JOSEException ex) {
			throw new IllegalArgumentException("JWT verification key is invalid.", ex);
		}
	}

	public JWTClaimsSet parseAndValidateToken(String token) {
		if (token == null || token.isBlank()) {
			throw new IllegalArgumentException("JWT token must not be blank.");
		}
		try {
			SignedJWT signedJwt = SignedJWT.parse(token);
			if (!EXPECTED_ALGORITHM.equals(signedJwt.getHeader().getAlgorithm().getName())) {
				throw new IllegalArgumentException("Unsupported JWT algorithm: expected HS256.");
			}
			if (!signedJwt.verify(verifier)) {
				throw new IllegalArgumentException("JWT signature is invalid.");
			}
			JWTClaimsSet claims = signedJwt.getJWTClaimsSet();
			if (!jwtProperties.getIssuer().equals(claims.getIssuer())) {
				throw new IllegalArgumentException("JWT issuer is invalid.");
			}
			if (!TOKEN_TYPE_ACCESS.equals(claims.getStringClaim(CLAIM_TOKEN_TYPE))) {
				throw new IllegalArgumentException("JWT token type must be ACCESS.");
			}
			Date expiration = claims.getExpirationTime();
			if (expiration == null) {
				throw new IllegalArgumentException("JWT expiration (exp) claim is required.");
			}
			if (!clock.instant().isBefore(expiration.toInstant())) {
				throw new ExpiredTokenException();
			}
			Date notBefore = claims.getDateClaim("nbf");
			if (notBefore != null && clock.instant().isBefore(notBefore.toInstant())) {
				throw new IllegalArgumentException("JWT not-before (nbf) claim has not been reached.");
			}
			String subject = claims.getSubject();
			if (subject == null || subject.isBlank()) {
				throw new IllegalArgumentException("JWT subject (sub) must not be blank.");
			}
			return claims;
		} catch (ParseException | JOSEException ex) {
			throw new IllegalArgumentException("JWT token is invalid.", ex);
		}
	}

	public UUID extractUserId(JWTClaimsSet claims) {
		Objects.requireNonNull(claims, "claims must not be null");
		String subject = claims.getSubject();
		if (subject == null || subject.isBlank()) {
			throw new IllegalArgumentException("JWT subject (sub) must not be blank.");
		}
		try {
			return UUID.fromString(subject.trim());
		} catch (IllegalArgumentException ex) {
			throw new IllegalArgumentException("JWT subject (sub) must be a valid UUID.", ex);
		}
	}

	public List<String> extractRoles(JWTClaimsSet claims) {
		Objects.requireNonNull(claims, "claims must not be null");
		Object rawRoles = claims.getClaim(CLAIM_ROLES);
		if (!(rawRoles instanceof List<?> roleList)) {
			return Collections.emptyList();
		}
		return roleList.stream()
				.filter(String.class::isInstance)
				.map(String.class::cast)
				.filter(role -> !role.isBlank())
				.toList();
	}

	public static Long extractTokenVersion(JWTClaimsSet claims) {
		if (claims == null) {
			return null;
		}
		Object raw = claims.getClaim(CLAIM_TOKEN_VERSION);
		if (raw instanceof Integer || raw instanceof Long || raw instanceof Short || raw instanceof Byte) {
			long version = ((Number) raw).longValue();
			return version >= 0 ? version : null;
		}
		if (raw instanceof BigInteger bigInt) {
			if (bigInt.signum() < 0 || bigInt.compareTo(BigInteger.valueOf(Long.MAX_VALUE)) > 0) {
				return null;
			}
			return bigInt.longValueExact();
		}
		return null;
	}

	public boolean isTokenValid(String token) {
		if (token == null || token.isBlank()) {
			return false;
		}
		try {
			JWTClaimsSet claims = parseAndValidateToken(token);
			extractUserId(claims);
			return extractTokenVersion(claims) != null;
		} catch (IllegalArgumentException ex) {
			return false;
		}
	}

	public static final class ExpiredTokenException extends IllegalArgumentException {

		private ExpiredTokenException() {
			super("JWT token has expired.");
		}
	}
}
