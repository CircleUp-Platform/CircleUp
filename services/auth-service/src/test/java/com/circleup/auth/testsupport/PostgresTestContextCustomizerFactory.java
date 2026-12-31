package com.circleup.auth.testsupport;

import org.springframework.boot.test.util.TestPropertyValues;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.test.context.ContextConfigurationAttributes;
import org.springframework.test.context.ContextCustomizer;
import org.springframework.test.context.ContextCustomizerFactory;
import org.springframework.test.context.MergedContextConfiguration;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.util.List;

/**
 * Automatically starts a shared PostgreSQL 17.12 Testcontainers instance for local Spring Boot
 * tests when no external SPRING_DATASOURCE_URL (such as the CI PostgreSQL service container)
 * is already configured.
 *
 * Can be disabled explicitly with circleup.test.postgres.enabled=false.
 */
public class PostgresTestContextCustomizerFactory implements ContextCustomizerFactory {

	@Override
	public ContextCustomizer createContextCustomizer(
			Class<?> testClass,
			List<ContextConfigurationAttributes> configAttributes
	) {
		return new PostgresContextCustomizer();
	}

	private static final class PostgresContextCustomizer implements ContextCustomizer {

		@Override
		public void customizeContext(
				ConfigurableApplicationContext context,
				MergedContextConfiguration mergedConfig
		) {
			String enabledFlag = context.getEnvironment().getProperty("circleup.test.postgres.enabled", "true");
			if ("false".equalsIgnoreCase(enabledFlag)) {
				return;
			}
			String externalUrl = System.getenv("SPRING_DATASOURCE_URL");
			if (externalUrl != null && !externalUrl.isBlank()) {
				return;
			}
			PostgreSQLContainer pg = PostgresTestContainerHolder.ensureStarted();
			TestPropertyValues.of(
					"spring.datasource.url=" + PostgresTestContainerHolder.jdbcUrlWithAuthSchema(pg),
					"spring.datasource.username=" + pg.getUsername(),
					"spring.datasource.password=" + pg.getPassword(),
					"spring.datasource.driver-class-name=org.postgresql.Driver"
			).applyTo(context);
		}

		@Override
		public boolean equals(Object other) {
			return other instanceof PostgresContextCustomizer;
		}

		@Override
		public int hashCode() {
			return PostgresContextCustomizer.class.hashCode();
		}
	}
}
