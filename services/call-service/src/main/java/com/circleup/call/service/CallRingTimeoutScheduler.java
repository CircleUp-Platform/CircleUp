package com.circleup.call.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Periodically sweeps unanswered RINGING invitations past their 45s ring timeout,
 * enforces max call duration, and cleans up stale ACTIVE calls (empty or without
 * creator for over 60s), including old stuck calls on startup.
 */
@Component
public class CallRingTimeoutScheduler {

	private static final Logger log = LoggerFactory.getLogger(CallRingTimeoutScheduler.class);

	private final CallService callService;

	public CallRingTimeoutScheduler(CallService callService) {
		this.callService = callService;
	}

	@EventListener(ApplicationReadyEvent.class)
	public void cleanupStuckCallsOnStartup() {
		try {
			int cleaned = callService.sweepStaleActiveCalls();
			if (cleaned > 0) {
				log.info("Cleaned up {} stale active call(s) on startup", cleaned);
			}
		} catch (RuntimeException ex) {
			log.warn("Startup stale call cleanup failed ({})", ex.getClass().getSimpleName());
		}
	}

	@Scheduled(fixedDelayString = "${circleup.calls.ring-sweep-ms:5000}")
	public void sweepExpiredInvitations() {
		try {
			int expired = callService.expireTimedOutInvitations();
			if (expired > 0) {
				log.debug("Expired {} unanswered call invitation(s)", expired);
			}
		} catch (RuntimeException ex) {
			log.warn("Call ring timeout sweep failed ({})", ex.getClass().getSimpleName());
		}
		try {
			int ended = callService.enforceMaxCallDuration();
			if (ended > 0) {
				log.debug("Ended {} active call(s) exceeding max duration rule", ended);
			}
		} catch (RuntimeException ex) {
			log.warn("Call max duration sweep failed ({})", ex.getClass().getSimpleName());
		}
		try {
			int stale = callService.sweepStaleActiveCalls();
			if (stale > 0) {
				log.debug("Ended {} stale active call(s) (empty or creator absent >60s)", stale);
			}
		} catch (RuntimeException ex) {
			log.warn("Stale active call sweep failed ({})", ex.getClass().getSimpleName());
		}
	}
}
