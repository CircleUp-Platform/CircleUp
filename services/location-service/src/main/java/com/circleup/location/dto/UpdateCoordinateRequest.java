package com.circleup.location.dto;

import jakarta.validation.constraints.NotNull;

public record UpdateCoordinateRequest(
		@NotNull(message = "latitude is required")
		Double latitude,

		@NotNull(message = "longitude is required")
		Double longitude,

		@NotNull(message = "accuracyMeters is required")
		Double accuracyMeters
) {
}
