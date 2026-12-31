package com.circleup.auth.testsupport;

import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Shared singleton PostgreSQL Testcontainers instance matching CI and production
 * (postgres:17.12-alpine3.24) for local self-contained Spring Boot integration tests.
 */
public final class PostgresTestContainerHolder {

	private static final String POSTGRES_IMAGE = "postgres:17.12-alpine3.24";
	private static volatile PostgreSQLContainer container;

	private PostgresTestContainerHolder() {
	}

	public static synchronized PostgreSQLContainer ensureStarted() {
		if (container != null && container.isRunning()) {
			return container;
		}
		PostgreSQLContainer pg = new PostgreSQLContainer(POSTGRES_IMAGE)
				.withDatabaseName("circleup_test")
				.withUsername("ci_test_user")
				.withPassword("ci_test_only_password");
		pg.start();
		container = pg;
		Runtime.getRuntime().addShutdownHook(new Thread(() -> {
			try {
				pg.stop();
			} catch (Exception ignored) {
			}
		}));
		return container;
	}

	public static String jdbcUrlWithAuthSchema(PostgreSQLContainer pg) {
		String base = pg.getJdbcUrl();
		String separator = base.contains("?") ? "&" : "?";
		return base + separator + "currentSchema=auth&sslmode=disable";
	}
}
