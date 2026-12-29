package com.circleup.call.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Periodically sweeps unanswered RINGING invitations past their 45s ring timeout.
 */
@Component
public class CallRingTimeoutScheduler {

	private static final Logger log = LoggerFactory.getLogger(CallRingTimeoutScheduler.class);

	private final CallService callService;

	public CallRingTimeoutScheduler(CallService callService) {
		this.callService = callService;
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
	}
}
