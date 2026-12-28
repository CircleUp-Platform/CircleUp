package com.circleup.call.signaling;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * In-memory SSE signaling registry for real-time incoming-call ringing and participant updates.
 * PostgreSQL remains authoritative: clients recover active invitations via GET /api/calls/incoming.
 * Payloads never contain LiveKit tokens, API secrets, or internal room names.
 */
@Service
public class CallSignalingService {

	private static final Logger log = LoggerFactory.getLogger(CallSignalingService.class);
	private static final long SSE_TIMEOUT_MS = 3_600_000L; // 1 hour; client reconnects automatically

	private final ConcurrentHashMap<UUID, CopyOnWriteArrayList<SseEmitter>> emittersByUser = new ConcurrentHashMap<>();

	public SseEmitter subscribe(UUID userId) {
		SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
		CopyOnWriteArrayList<SseEmitter> list =
				emittersByUser.computeIfAbsent(userId, ignored -> new CopyOnWriteArrayList<>());
		list.add(emitter);

		Runnable cleanup = () -> removeEmitter(userId, emitter);
		emitter.onCompletion(cleanup);
		emitter.onTimeout(cleanup);
		emitter.onError(ex -> cleanup.run());

		try {
			emitter.send(SseEmitter.event().name("connected").data("ok"));
		} catch (IOException ex) {
			cleanup.run();
		}
		return emitter;
	}

	public void sendToUser(UUID userId, String eventName, Object payload) {
		if (userId == null) {
			return;
		}
		List<SseEmitter> emitters = emittersByUser.get(userId);
		if (emitters == null || emitters.isEmpty()) {
			return;
		}
		for (SseEmitter emitter : emitters) {
			try {
				emitter.send(SseEmitter.event().name(eventName).data(payload));
			} catch (Exception ex) {
				log.debug("Removing dead SSE emitter for user={} event={}", userId, eventName);
				removeEmitter(userId, emitter);
			}
		}
	}

	public void sendToUsers(Collection<UUID> userIds, String eventName, Object payload) {
		if (userIds == null || userIds.isEmpty()) {
			return;
		}
		for (UUID userId : userIds) {
			sendToUser(userId, eventName, payload);
		}
	}

	int activeEmitterCount(UUID userId) {
		List<SseEmitter> emitters = emittersByUser.get(userId);
		return emitters != null ? emitters.size() : 0;
	}

	private void removeEmitter(UUID userId, SseEmitter emitter) {
		CopyOnWriteArrayList<SseEmitter> list = emittersByUser.get(userId);
		if (list != null) {
			list.remove(emitter);
			if (list.isEmpty()) {
				emittersByUser.remove(userId, list);
			}
		}
	}
}
