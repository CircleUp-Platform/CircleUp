package com.circleup.location.service;

import com.circleup.location.dto.LocationBroadcastEvent;

/**
 * Publishes real-time location updates and session lifecycle events to authorized group subscribers.
 */
public interface LocationBroadcastPublisher {

	void publish(LocationBroadcastEvent event);
}
