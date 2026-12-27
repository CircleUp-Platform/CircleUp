package com.circleup.location.dto;

import java.util.List;
import java.util.UUID;

public record GroupLiveLocationsResponse(
		UUID groupId,
		List<LiveMemberLocationResponse> activeMembers
) {
}
