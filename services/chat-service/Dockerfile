# syntax=docker/dockerfile:1

FROM maven:3.9.9-eclipse-temurin-21 AS build
WORKDIR /workspace

COPY pom.xml .
RUN mvn -B dependency:go-offline

COPY src src
RUN mvn -B -DskipTests clean package

FROM eclipse-temurin:21-jre-alpine AS runtime
WORKDIR /app

RUN apk upgrade --no-cache \
    && addgroup -S appgroup \
    && adduser -S -u 10001 appuser -G appgroup

COPY --from=build --chown=appuser:appgroup /workspace/target/chat-service-*.jar /app/app.jar

USER appuser:appgroup

EXPOSE 8093

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
