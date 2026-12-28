package com.circleup.chat.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "circleup.jwt")
public class JwtProperties {

	private String secret;
	private String issuer = "circleup-auth-service";
	private Revocation revocation = new Revocation();

	public String getSecret() {
		return secret;
	}

	public void setSecret(String secret) {
		this.secret = secret;
	}

	public String getIssuer() {
		return issuer;
	}

	public void setIssuer(String issuer) {
		this.issuer = issuer;
	}

	public Revocation getRevocation() {
		return revocation;
	}

	public void setRevocation(Revocation revocation) {
		this.revocation = revocation;
	}

	public void validate() {
		if (secret == null || secret.isBlank()) {
			throw new IllegalStateException("JWT signing secret (CIRCLEUP_JWT_SECRET) must not be blank.");
		}
		if (issuer == null || issuer.isBlank()) {
			throw new IllegalStateException("JWT issuer must not be blank.");
		}
	}

	public static class Revocation {
		private String keyPrefix = "circleup:auth";

		public String getKeyPrefix() {
			return keyPrefix;
		}

		public void setKeyPrefix(String keyPrefix) {
			this.keyPrefix = keyPrefix;
		}
	}
}
