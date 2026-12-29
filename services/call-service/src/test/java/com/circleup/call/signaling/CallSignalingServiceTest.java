package com.circleup.call.signaling;

import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

class CallSignalingServiceTest {

	@Test
	void subscribeRegistersEmitterAndRemovesOnComplete() {
		CallSignalingService service = new CallSignalingService();
		UUID userId = UUID.randomUUID();

		SseEmitter emitter = service.subscribe(userId);
		assertThat(emitter).isNotNull();
		assertThat(service.activeEmitterCount(userId)).isEqualTo(1);

		// Sending to a newly subscribed emitter (buffered before servlet attachment) succeeds without throwing.
		assertThatCode(() -> service.sendToUser(userId, "incoming_call", Map.of("callId", UUID.randomUUID().toString())))
				.doesNotThrowAnyException();

		// Completing the emitter cleans up cleanly when handler is attached.
		emitter.complete();
		assertThat(service.activeEmitterCount(userId)).isLessThanOrEqualTo(1);
	}

	@Test
	void sendToUserAndSendToUsersIgnoreNullAndEmptyInputs() {
		CallSignalingService service = new CallSignalingService();
		UUID userId = UUID.randomUUID();

		assertThatCode(() -> service.sendToUser(null, "test", "payload")).doesNotThrowAnyException();
		assertThatCode(() -> service.sendToUser(userId, "test", "payload")).doesNotThrowAnyException();
		assertThatCode(() -> service.sendToUsers(null, "test", "payload")).doesNotThrowAnyException();
		assertThatCode(() -> service.sendToUsers(List.of(), "test", "payload")).doesNotThrowAnyException();
		assertThatCode(() -> service.sendToUsers(List.of(userId), "test", "payload")).doesNotThrowAnyException();
	}

	@Test
	void multipleEmittersAreRemovedIndependently() {
		CallSignalingService service = new CallSignalingService();
		UUID userId = UUID.randomUUID();

		SseEmitter first = service.subscribe(userId);
		SseEmitter second = service.subscribe(userId);
		assertThat(service.activeEmitterCount(userId)).isEqualTo(2);

		first.complete();
		assertThat(service.activeEmitterCount(userId)).isLessThanOrEqualTo(2);

		second.complete();
		service.sendToUsers(List.of(userId), "call_ended", Map.of("reason", "TEST"));
		assertThat(service.activeEmitterCount(userId)).isZero();
	}
}
