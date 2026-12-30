package com.circleup.call.service;

import com.circleup.call.client.FriendshipClient;
import com.circleup.call.client.GroupMembershipClient;
import com.circleup.call.client.NotificationEventPublisher;
import com.circleup.call.client.NotificationEventPublisher.NotificationPayload;
import com.circleup.call.client.PlatformRuleClient;
import com.circleup.call.dto.CallHistoryItemResponse;
import com.circleup.call.dto.CallHistoryPageResponse;
import com.circleup.call.dto.CallJoinResponse;
import com.circleup.call.dto.CallParticipantResponse;
import com.circleup.call.dto.CallSessionResponse;
import com.circleup.call.dto.IncomingCallResponse;
import com.circleup.call.dto.StartCallRequest;
import com.circleup.call.entity.CallParticipant;
import com.circleup.call.entity.CallSession;
import com.circleup.call.entity.CallStatus;
import com.circleup.call.entity.ParticipantStatus;
import com.circleup.call.livekit.LiveKitClient;
import com.circleup.call.repository.CallParticipantRepository;
import com.circleup.call.repository.CallSessionRepository;
import com.circleup.call.signaling.CallSignalingService;
import com.circleup.grpc.notification.v1.NotificationReferenceType;
import com.circleup.grpc.notification.v1.NotificationType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Orchestrates group-wide audio/video call lifecycle, ringing invitations,
 * accept/decline/join/leave/end transitions, 45s unanswered timeout cleanup,
 * SSE signaling, LiveKit room/token integration, and fail-open notifications.
 */
@Service
public class CallService {

	private static final Logger log = LoggerFactory.getLogger(CallService.class);
	public static final Duration DEFAULT_RING_TIMEOUT = Duration.ofSeconds(45);
	private static final List<ParticipantStatus> ELIGIBLE_SIGNALING_STATUSES =
			List.of(ParticipantStatus.JOINED, ParticipantStatus.RINGING);

	private final CallSessionRepository callSessionRepository;
	private final CallParticipantRepository callParticipantRepository;
	private final GroupMembershipClient groupMembershipClient;
	private final FriendshipClient friendshipClient;
	private final LiveKitClient liveKitClient;
	private final TransactionTemplate txTemplate;
	private final CallSignalingService signalingService;
	private final NotificationEventPublisher notificationPublisher;
	private final Duration ringTimeout;
	private final PlatformRuleClient platformRuleClient;

	@Autowired
	public CallService(
			CallSessionRepository callSessionRepository,
			CallParticipantRepository callParticipantRepository,
			GroupMembershipClient groupMembershipClient,
			LiveKitClient liveKitClient,
			PlatformTransactionManager transactionManager,
			ObjectProvider<CallSignalingService> signalingProvider,
			ObjectProvider<NotificationEventPublisher> notificationPublisherProvider,
			ObjectProvider<PlatformRuleClient> platformRuleClientProvider,
			ObjectProvider<FriendshipClient> friendshipClientProvider,
			@Value("${circleup.calls.ring-timeout:45s}") Duration ringTimeout
	) {
		this(
				callSessionRepository,
				callParticipantRepository,
				groupMembershipClient,
				friendshipClientProvider != null ? friendshipClientProvider.getIfAvailable() : null,
				liveKitClient,
				transactionManager,
				signalingProvider != null ? signalingProvider.getIfAvailable() : null,
				notificationPublisherProvider != null ? notificationPublisherProvider.getIfAvailable() : null,
				platformRuleClientProvider != null ? platformRuleClientProvider.getIfAvailable() : null,
				ringTimeout
		);
	}

	/**
	 * Backwards-compatible constructor for existing unit/integration tests.
	 */
	public CallService(
			CallSessionRepository callSessionRepository,
			CallParticipantRepository callParticipantRepository,
			GroupMembershipClient groupMembershipClient,
			LiveKitClient liveKitClient
	) {
		this(callSessionRepository, callParticipantRepository, groupMembershipClient, null, liveKitClient, null,
				(CallSignalingService) null, (NotificationEventPublisher) null, null, DEFAULT_RING_TIMEOUT);
	}

	public CallService(
			CallSessionRepository callSessionRepository,
			CallParticipantRepository callParticipantRepository,
			GroupMembershipClient groupMembershipClient,
			LiveKitClient liveKitClient,
			CallSignalingService signalingService,
			NotificationEventPublisher notificationPublisher,
			Duration ringTimeout
	) {
		this(callSessionRepository, callParticipantRepository, groupMembershipClient, null, liveKitClient, null,
				signalingService, notificationPublisher, null, ringTimeout);
	}

	public CallService(
			CallSessionRepository callSessionRepository,
			CallParticipantRepository callParticipantRepository,
			GroupMembershipClient groupMembershipClient,
			LiveKitClient liveKitClient,
			PlatformRuleClient platformRuleClient
	) {
		this(callSessionRepository, callParticipantRepository, groupMembershipClient, null, liveKitClient, null,
				(CallSignalingService) null, (NotificationEventPublisher) null, platformRuleClient, DEFAULT_RING_TIMEOUT);
	}

	public CallService(
			CallSessionRepository callSessionRepository,
			CallParticipantRepository callParticipantRepository,
			GroupMembershipClient groupMembershipClient,
			FriendshipClient friendshipClient,
			LiveKitClient liveKitClient,
			CallSignalingService signalingService,
			NotificationEventPublisher notificationPublisher,
			Duration ringTimeout
	) {
		this(callSessionRepository, callParticipantRepository, groupMembershipClient, friendshipClient, liveKitClient, null,
				signalingService, notificationPublisher, null, ringTimeout);
	}

	private CallService(
			CallSessionRepository callSessionRepository,
			CallParticipantRepository callParticipantRepository,
			GroupMembershipClient groupMembershipClient,
			FriendshipClient friendshipClient,
			LiveKitClient liveKitClient,
			PlatformTransactionManager transactionManager,
			CallSignalingService signalingService,
			NotificationEventPublisher notificationPublisher,
			PlatformRuleClient platformRuleClient,
			Duration ringTimeout
	) {
		this.callSessionRepository = callSessionRepository;
		this.callParticipantRepository = callParticipantRepository;
		this.groupMembershipClient = groupMembershipClient;
		this.friendshipClient = friendshipClient;
		this.liveKitClient = liveKitClient;
		this.txTemplate = transactionManager != null ? new TransactionTemplate(transactionManager) : null;
		this.signalingService = signalingService;
		this.notificationPublisher = notificationPublisher;
		this.platformRuleClient = platformRuleClient;
		this.ringTimeout = (ringTimeout != null && !ringTimeout.isZero() && !ringTimeout.isNegative())
				? ringTimeout
				: DEFAULT_RING_TIMEOUT;
	}

	@Transactional(readOnly = true)
	public CallSessionResponse getEventCall(UUID actorUserId, UUID groupId, UUID eventId) {
		assertGroupMember(groupId, actorUserId);
		return callSessionRepository.findFirstByGroupIdAndEventIdOrderByStartedAtDesc(groupId, eventId)
				.map(session -> CallSessionResponse.from(
						session,
						callParticipantRepository.findByCallIdOrderByJoinedAtAsc(session.getId())
								.stream()
								.map(CallParticipantResponse::from)
								.toList()
				))
				.orElse(null);
	}

	public CallJoinResponse startCall(UUID actorUserId, StartCallRequest request) {
		if (request.groupId() == null && request.recipientUserId() != null) {
			return startDirectCall(actorUserId, request);
		}
		if (request.groupId() == null) {
			throw new IllegalArgumentException("Either groupId or recipientUserId is required.");
		}
		assertGroupMember(request.groupId(), actorUserId);

		// Dynamic platform rule check BEFORE creating LiveKit room.
		if (platformRuleClient != null && platformRuleClient.isEnabled()) {
			var callsEnabled = platformRuleClient.getOptionalBooleanRule("feature.calls.enabled", null, null);
			if (callsEnabled.isPresent() && !callsEnabled.get()) {
				throw new GroupAccessDeniedException("Group calling is currently disabled by platform policy.");
			}
		}

		if (request.eventId() != null) {
			callSessionRepository.findFirstByGroupIdAndEventIdAndStatus(request.groupId(), request.eventId(), CallStatus.ACTIVE)
					.ifPresent(existing -> {
						throw new ResourceConflictException("An active call already exists for this event.");
					});
		}

		callSessionRepository.findFirstByGroupIdAndStatus(request.groupId(), CallStatus.ACTIVE)
				.ifPresent(existing -> {
					throw new ResourceConflictException("An active call already exists for this group.");
				});

		GroupMembershipClient.GroupMembers groupMembers = groupMembershipClient.listGroupMembers(request.groupId());
		List<UUID> invitees = groupMembers != null && groupMembers.memberUserIds() != null
				? groupMembers.memberUserIds().stream()
						.filter(id -> id != null && !id.equals(actorUserId))
						.distinct()
						.toList()
				: List.of();
		String groupName = groupMembers != null ? groupMembers.groupName() : null;

		UUID callId = UUID.randomUUID();
		String roomName = "circleup-" + request.groupId() + "-" + callId;

		// External LiveKit calls execute outside DB transaction
		liveKitClient.createRoom(roomName);
		final Instant[] ringBounds = new Instant[2];
		try {
			LiveKitClient.LiveKitAccessToken token = generateNamedParticipantToken(roomName, actorUserId);
			CallSessionResponse sessionResp = executeInTx(() -> {
				Instant now = Instant.now();
				Instant ringExpiresAt = now.plus(ringTimeout);
				ringBounds[0] = now;
				ringBounds[1] = ringExpiresAt;

				CallSession newSession = new CallSession(callId, request.groupId(), groupName, actorUserId, roomName, request.callType(), now);
				newSession.setEventId(request.eventId());
				CallSession session = callSessionRepository.save(newSession);
				List<CallParticipantResponse> savedParticipants = new ArrayList<>();
				CallParticipant creator = callParticipantRepository.save(
						new CallParticipant(UUID.randomUUID(), callId, actorUserId, now)
				);
				savedParticipants.add(CallParticipantResponse.from(creator));

				for (UUID inviteeId : invitees) {
					CallParticipant ringing = callParticipantRepository.save(
							CallParticipant.ringing(UUID.randomUUID(), callId, inviteeId, now, ringExpiresAt)
					);
					savedParticipants.add(CallParticipantResponse.from(ringing));
				}
				return CallSessionResponse.from(session, savedParticipants);
			});

			// Strictly post-commit and outside DB locks: SSE incoming-call signaling + fail-open notifications
			if (!invitees.isEmpty()) {
				IncomingCallResponse incoming = new IncomingCallResponse(
						callId,
						request.groupId(),
						groupName,
						actorUserId,
						request.callType(),
						ringBounds[0],
						ringBounds[1]
				);
				if (signalingService != null) {
					signalingService.sendToUsers(invitees, "CALL_INCOMING", incoming);
				}
				if (notificationPublisher != null) {
					for (UUID inviteeId : invitees) {
						notificationPublisher.publish(new NotificationPayload(
								inviteeId.toString(),
								actorUserId.toString(),
								NotificationType.CALL_STARTED,
								"Incoming group call",
								"A group call has started. Join your group.",
								NotificationReferenceType.CALL,
								callId.toString(),
								request.groupId().toString(),
								"CALL_STARTED:" + callId + ":" + inviteeId
						));
					}
				}
			}

			return new CallJoinResponse(sessionResp, token.token(), token.serverUrl(), token.expiresAt());
		} catch (DataIntegrityViolationException ex) {
			cleanupRoomQuietly(roomName, callId);
			throw new ResourceConflictException("An active call already exists for this group.");
		} catch (RuntimeException ex) {
			cleanupRoomQuietly(roomName, callId);
			throw ex;
		}
	}

	public CallJoinResponse startDirectCall(UUID actorUserId, StartCallRequest request) {
		UUID recipientId = request.recipientUserId();
		if (recipientId == null || recipientId.equals(actorUserId)) {
			throw new IllegalArgumentException("Cannot start a direct call with yourself.");
		}
		// Dynamic platform rule check BEFORE creating LiveKit room.
		if (platformRuleClient != null && platformRuleClient.isEnabled()) {
			var callsEnabled = platformRuleClient.getOptionalBooleanRule("feature.calls.enabled", null, null);
			if (callsEnabled.isPresent() && !callsEnabled.get()) {
				throw new GroupAccessDeniedException("Calling is currently disabled by platform policy.");
			}
		}
		assertFriends(actorUserId, recipientId);

		boolean recipientBusy = callParticipantRepository.existsByUserIdAndStatus(recipientId, ParticipantStatus.JOINED);
		UUID callId = UUID.randomUUID();
		String roomName = "circleup-dm-" + callId;

		if (recipientBusy) {
			CallSessionResponse busyResp = executeInTx(() -> {
				Instant now = Instant.now();
				CallSession session = CallSession.createDirect(
						callId, actorUserId, recipientId, request.conversationId(), roomName, request.callType(), now);
				session.end(actorUserId, now);
				CallSession saved = callSessionRepository.save(session);
				CallParticipant caller = callParticipantRepository.save(
						new CallParticipant(UUID.randomUUID(), callId, actorUserId, now));
				caller.leave(now);
				callParticipantRepository.save(caller);
				CallParticipant busyRecipient = callParticipantRepository.save(
						CallParticipant.busy(UUID.randomUUID(), callId, recipientId, now));
				return CallSessionResponse.from(saved, List.of(
						CallParticipantResponse.from(caller),
						CallParticipantResponse.from(busyRecipient)
				));
			});
			return new CallJoinResponse(busyResp, null, null, null);
		}

		liveKitClient.createRoom(roomName);
		final Instant[] ringBounds = new Instant[2];
		try {
			LiveKitClient.LiveKitAccessToken token = generateNamedParticipantToken(roomName, actorUserId);
			CallSessionResponse sessionResp = executeInTx(() -> {
				Instant now = Instant.now();
				Instant ringExpiresAt = now.plus(ringTimeout);
				ringBounds[0] = now;
				ringBounds[1] = ringExpiresAt;

				CallSession session = callSessionRepository.save(
						CallSession.createDirect(callId, actorUserId, recipientId, request.conversationId(), roomName, request.callType(), now)
				);
				CallParticipant caller = callParticipantRepository.save(
						new CallParticipant(UUID.randomUUID(), callId, actorUserId, now)
				);
				CallParticipant callee = callParticipantRepository.save(
						CallParticipant.ringing(UUID.randomUUID(), callId, recipientId, now, ringExpiresAt)
				);
				return CallSessionResponse.from(session, List.of(
						CallParticipantResponse.from(caller),
						CallParticipantResponse.from(callee)
				));
			});

			IncomingCallResponse incoming = new IncomingCallResponse(
					callId,
					null,
					null,
					actorUserId,
					request.callType(),
					ringBounds[0],
					ringBounds[1]
			);
			if (signalingService != null) {
				signalingService.sendToUsers(List.of(recipientId), "CALL_INCOMING", incoming);
			}
			if (notificationPublisher != null) {
				notificationPublisher.publish(new NotificationPayload(
						recipientId.toString(),
						actorUserId.toString(),
						NotificationType.CALL_STARTED,
						"Incoming call",
						"A friend is calling you.",
						NotificationReferenceType.CALL,
						callId.toString(),
						"",
						"CALL_STARTED:" + callId + ":" + recipientId
				));
			}
			return new CallJoinResponse(sessionResp, token.token(), token.serverUrl(), token.expiresAt());
		} catch (RuntimeException ex) {
			cleanupRoomQuietly(roomName, callId);
			throw ex;
		}
	}

	public CallJoinResponse acceptCall(UUID actorUserId, UUID callId) {
		CallSession initial = requireCall(callId);
		assertCallAccess(initial, actorUserId);

		// Lock call_sessions first (consistent order: call_sessions -> call_participants),
		// verify ACTIVE, and atomically transition RINGING -> JOINED BEFORE issuing LiveKit token.
		final boolean[] transitioned = {false};
		CallSessionResponse sessionResp = executeInTx(() -> {
			Instant now = Instant.now();
			CallSession session = requireCallForUpdate(callId);
			if (session.getStatus() != CallStatus.ACTIVE) {
				throw new ResourceConflictException("Cannot accept a call that has already ended.");
			}
			CallParticipant participant = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId)
					.orElseThrow(() -> new GroupAccessDeniedException("You were not invited to this call."));

			if (participant.getStatus() == ParticipantStatus.JOINED) {
				// Idempotent repeat accept
			} else if (participant.getStatus() == ParticipantStatus.RINGING) {
				// Enforce dynamic max participant cap inside locked call_sessions transaction.
				if (platformRuleClient != null && platformRuleClient.isEnabled()) {
					var maxPartOpt = platformRuleClient.getOptionalLongRule("call.participants.max", null, null);
					if (maxPartOpt.isPresent()) {
						long joinedCount = callParticipantRepository.countByCallIdAndStatus(callId, ParticipantStatus.JOINED);
						if (joinedCount >= maxPartOpt.getAsLong()) {
							throw new ResourceConflictException(
									"This call has reached the maximum allowed participants (" + maxPartOpt.getAsLong() + ")."
							);
						}
					}
				}
				int updated = callParticipantRepository.acceptIfRinging(callId, actorUserId, now);
				if (updated == 0) {
					CallParticipant latest = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId).orElse(null);
					if (latest != null && latest.getStatus() == ParticipantStatus.JOINED) {
						// Concurrent accept won; treat idempotently
					} else if (latest != null && latest.getStatus() == ParticipantStatus.RINGING
							&& latest.getRingExpiresAt() != null && !latest.getRingExpiresAt().isAfter(now)) {
						throw new ResourceConflictException("This call invitation has expired.");
					} else {
						throw new ResourceConflictException("This call invitation can no longer be accepted.");
					}
				} else {
					transitioned[0] = true;
				}
			} else {
				throw new ResourceConflictException("This call invitation can no longer be accepted.");
			}

			List<CallParticipantResponse> participants = callParticipantRepository.findByCallIdOrderByJoinedAtAsc(callId)
					.stream().map(CallParticipantResponse::from).toList();
			return CallSessionResponse.from(session, participants);
		});

		LiveKitClient.LiveKitAccessToken token = generateNamedParticipantToken(sessionResp.roomName(), actorUserId);
		if (transitioned[0]) {
			broadcastParticipantUpdate(sessionResp, actorUserId, ParticipantStatus.JOINED);
		}
		return new CallJoinResponse(sessionResp, token.token(), token.serverUrl(), token.expiresAt());
	}

	public CallParticipantResponse declineCall(UUID actorUserId, UUID callId) {
		CallSession initial = requireCall(callId);
		assertCallAccess(initial, actorUserId);

		final boolean[] transitioned = {false};
		final boolean[] autoEnded = {false};
		final String[] roomToCleanup = {null};
		CallParticipantResponse response = executeInTx(() -> {
			Instant now = Instant.now();
			CallSession session = requireCallForUpdate(callId);
			CallParticipant participant = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId)
					.orElseThrow(() -> new GroupAccessDeniedException("You were not invited to this call."));

			if (participant.getStatus() == ParticipantStatus.DECLINED) {
				return CallParticipantResponse.from(participant); // Idempotent
			}
			if (session.getStatus() != CallStatus.ACTIVE || participant.getStatus() != ParticipantStatus.RINGING) {
				throw new ResourceConflictException("Only a ringing invitation can be declined.");
			}
			int updated = callParticipantRepository.declineIfRinging(callId, actorUserId, now);
			if (updated == 0) {
				CallParticipant latest = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId)
						.orElseThrow(() -> new ResourceConflictException("Only a ringing invitation can be declined."));
				if (latest.getStatus() == ParticipantStatus.DECLINED) {
					return CallParticipantResponse.from(latest);
				}
				throw new ResourceConflictException("Only a ringing invitation can be declined.");
			}
			transitioned[0] = true;
			CallParticipant updatedParticipant = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId)
					.orElse(participant);
			if (autoEndIfCallerAloneLocked(session, now)) {
				autoEnded[0] = true;
				roomToCleanup[0] = session.getRoomName();
			}
			return CallParticipantResponse.from(updatedParticipant);
		});

		if (transitioned[0] && signalingService != null) {
			List<UUID> targets = eligibleSignalingTargets(callId);
			signalingService.sendToUsers(targets, "CALL_PARTICIPANT_UPDATED", Map.of(
					"callId", callId.toString(),
					"groupId", initial.getGroupId() != null ? initial.getGroupId().toString() : "",
					"userId", actorUserId.toString(),
					"status", ParticipantStatus.DECLINED.name()
			));
		}
		if (autoEnded[0]) {
			if (signalingService != null) {
				List<UUID> endedTargets = List.of(initial.getCreatedByUserId(), actorUserId).stream().distinct().toList();
				signalingService.sendToUsers(endedTargets, "CALL_ENDED", Map.of(
						"callId", callId.toString(),
						"groupId", initial.getGroupId() != null ? initial.getGroupId().toString() : "",
						"reason", "ALL_INVITEES_TERMINAL"
				));
			}
			cleanupRoomQuietly(roomToCleanup[0], callId);
		}
		return response;
	}

	public CallJoinResponse joinCall(UUID actorUserId, UUID callId) {
		CallSession initial = requireCall(callId);
		assertCallAccess(initial, actorUserId);

		// Lock call_sessions first, validate ACTIVE status and participant invitation state
		// strictly BEFORE issuing a LiveKit token.
		final boolean[] transitioned = {false};
		CallSessionResponse sessionResp = executeInTx(() -> {
			Instant now = Instant.now();
			CallSession session = requireCallForUpdate(callId);
			if (session.getStatus() != CallStatus.ACTIVE) {
				throw new ResourceConflictException("Cannot join a call that has already ended.");
			}

			CallParticipant participant = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId)
					.orElseThrow(() -> new GroupAccessDeniedException("You were not invited to this call."));

			if (participant.getStatus() == ParticipantStatus.JOINED) {
				// Legitimate JOINED participant reconnect
			} else if (participant.getStatus() == ParticipantStatus.RINGING) {
				int updated = callParticipantRepository.acceptIfRinging(callId, actorUserId, now);
				if (updated == 0) {
					CallParticipant latest = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId).orElse(null);
					if (latest != null && latest.getStatus() == ParticipantStatus.JOINED) {
						// Concurrent accept/join won
					} else if (latest != null && latest.getStatus() == ParticipantStatus.RINGING
							&& latest.getRingExpiresAt() != null && !latest.getRingExpiresAt().isAfter(now)) {
						throw new ResourceConflictException("This call invitation has expired.");
					} else {
						throw new ResourceConflictException("This call invitation can no longer be joined.");
					}
				} else {
					transitioned[0] = true;
				}
			} else if (participant.getStatus() == ParticipantStatus.LEFT) {
				int updated = callParticipantRepository.rejoinIfLeft(callId, actorUserId, now);
				if (updated == 0) {
					CallParticipant latest = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId).orElse(null);
					if (latest == null || latest.getStatus() != ParticipantStatus.JOINED) {
						throw new ResourceConflictException("This call invitation can no longer be joined.");
					}
				} else {
					transitioned[0] = true;
				}
			} else {
				throw new ResourceConflictException("This call invitation can no longer be joined.");
			}

			List<CallParticipantResponse> participants = callParticipantRepository.findByCallIdOrderByJoinedAtAsc(callId)
					.stream().map(CallParticipantResponse::from).toList();
			return CallSessionResponse.from(session, participants);
		});

		// Token signing strictly AFTER authorization & DB state validation succeed
		LiveKitClient.LiveKitAccessToken token = generateNamedParticipantToken(sessionResp.roomName(), actorUserId);
		if (transitioned[0]) {
			broadcastParticipantUpdate(sessionResp, actorUserId, ParticipantStatus.JOINED);
		}
		return new CallJoinResponse(sessionResp, token.token(), token.serverUrl(), token.expiresAt());
	}

	public CallParticipantResponse leaveCall(UUID actorUserId, UUID callId) {
		CallSession initial = requireCall(callId);
		assertCallAccess(initial, actorUserId);

		if (initial.getStatus() == CallStatus.ENDED) {
			throw new ResourceConflictException("Cannot leave a call that has already ended.");
		}

		// One-to-one call: either person hanging up ends it for both.
		// Group call: the creator hanging up ends it for everyone.
		boolean shouldEndForEveryone = initial.getGroupId() == null
				|| initial.getCreatedByUserId().equals(actorUserId);
		if (shouldEndForEveryone) {
			endCallInternal(initial, actorUserId, initial.getGroupId() == null ? "DIRECT_ENDED" : "CREATOR_LEFT");
			CallParticipant updated = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId).orElse(null);
			if (updated != null) {
				return CallParticipantResponse.from(updated);
			}
			throw new ResourceNotFoundException("You are not a participant in this call.");
		}

		final boolean[] autoEndedEmpty = {false};
		final List<UUID> notifyUserIds = new ArrayList<>();
		CallParticipantResponse result = executeInTx(() -> {
			Instant now = Instant.now();
			CallSession session = requireCallForUpdate(callId);
			if (session.getStatus() == CallStatus.ENDED) {
				throw new ResourceConflictException("Cannot leave a call that has already ended.");
			}
			CallParticipant participant = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId)
					.orElseThrow(() -> new ResourceNotFoundException("You are not a participant in this call."));

			if (participant.getStatus() == ParticipantStatus.JOINED) {
				int updated = callParticipantRepository.leaveIfJoined(callId, actorUserId, now);
				if (updated > 0) {
					participant = callParticipantRepository.findByCallIdAndUserId(callId, actorUserId).orElse(participant);
				}
			}

			// If nobody is left JOINED or RINGING, auto-end the call cleanly
			long joinedLeft = callParticipantRepository.countByCallIdAndStatus(callId, ParticipantStatus.JOINED);
			long ringingLeft = callParticipantRepository.countByCallIdAndStatus(callId, ParticipantStatus.RINGING);
			if (joinedLeft == 0 && ringingLeft == 0) {
				int ended = callSessionRepository.endIfActive(callId, actorUserId, now);
				if (ended > 0) {
					autoEndedEmpty[0] = true;
					notifyUserIds.add(session.getCreatedByUserId());
					notifyUserIds.add(actorUserId);
				}
			}
			return CallParticipantResponse.from(participant);
		});

		if (autoEndedEmpty[0]) {
			if (signalingService != null && !notifyUserIds.isEmpty()) {
				signalingService.sendToUsers(notifyUserIds.stream().distinct().toList(), "CALL_ENDED", Map.of(
						"callId", callId.toString(),
						"groupId", initial.getGroupId() != null ? initial.getGroupId().toString() : "",
						"reason", "EMPTY_CALL"
				));
			}
			cleanupRoomQuietly(initial.getRoomName(), callId);
		}
		return result;
	}

	public CallSessionResponse endCall(UUID actorUserId, UUID callId) {
		CallSession initial = requireCall(callId);
		assertCallAccess(initial, actorUserId);

		// In group calls only the creator can end for everyone; in 1-to-1 either party can.
		if (initial.getGroupId() != null && !initial.getCreatedByUserId().equals(actorUserId)) {
			throw new GroupAccessDeniedException("Only the call creator can end this call.");
		}
		if (initial.getStatus() == CallStatus.ENDED) {
			throw new ResourceConflictException("This call has already ended.");
		}
		return endCallInternal(initial, actorUserId, "ENDED_BY_USER");
	}

	private CallSessionResponse endCallInternal(CallSession initial, UUID actorUserId, String reason) {
		UUID callId = initial.getId();
		List<UUID> notifyEndedUserIds = new ArrayList<>();
		CallSessionResponse response = executeInTx(() -> {
			Instant now = Instant.now();
			CallSession current = requireCallForUpdate(callId);
			int ended = callSessionRepository.endIfActive(callId, actorUserId, now);
			if (ended == 0 || current.getStatus() == CallStatus.ENDED) {
				List<CallParticipantResponse> ps = callParticipantRepository.findByCallIdOrderByJoinedAtAsc(callId)
						.stream().map(CallParticipantResponse::from).toList();
				return CallSessionResponse.from(current, ps);
			}

			// Snapshot eligible JOINED & RINGING users BEFORE bulk conditional updates
			List<CallParticipant> active = callParticipantRepository.findByCallIdAndStatus(callId, ParticipantStatus.JOINED);
			List<CallParticipant> ringing = callParticipantRepository.findByCallIdAndStatus(callId, ParticipantStatus.RINGING);
			for (CallParticipant p : active) {
				notifyEndedUserIds.add(p.getUserId());
			}
			for (CallParticipant p : ringing) {
				notifyEndedUserIds.add(p.getUserId());
			}

			// Active participants leave; early caller end cancels RINGING (NO CALL_MISSED!)
			callParticipantRepository.leaveAllJoinedForCall(callId, now);
			callParticipantRepository.cancelAllRingingForCall(callId, now);

			CallSession refreshed = callSessionRepository.findById(callId).orElse(current);
			List<CallParticipantResponse> participants = callParticipantRepository.findByCallIdOrderByJoinedAtAsc(callId)
					.stream().map(CallParticipantResponse::from).toList();
			return CallSessionResponse.from(refreshed, participants);
		});

		if (signalingService != null && !notifyEndedUserIds.isEmpty()) {
			signalingService.sendToUsers(notifyEndedUserIds.stream().distinct().toList(), "CALL_ENDED", Map.of(
					"callId", callId.toString(),
					"groupId", initial.getGroupId() != null ? initial.getGroupId().toString() : "",
					"reason", reason != null ? reason : "ENDED"
			));
		}

		// Best-effort LiveKit room cleanup OUTSIDE DB transaction
		cleanupRoomQuietly(response.roomName(), callId);
		return response;
	}

	/**
	 * Sweeps ACTIVE calls that have been left empty or without their creator for over 60 seconds,
	 * closing their LiveKit rooms and notifying any remaining ringing/joined participants.
	 */
	public int sweepStaleActiveCalls() {
		Instant now = Instant.now();
		Instant cutoff = now.minus(java.time.Duration.ofSeconds(60));
		List<CallSession> activeCalls = callSessionRepository.findAllByStatus(CallStatus.ACTIVE);
		int cleaned = 0;

		for (CallSession session : activeCalls) {
			UUID callId = session.getId();
			if (session.getStartedAt() != null && session.getStartedAt().isAfter(cutoff)) {
				continue;
			}
			long joined = callParticipantRepository.countByCallIdAndStatus(callId, ParticipantStatus.JOINED);
			long ringing = callParticipantRepository.countByCallIdAndStatus(callId, ParticipantStatus.RINGING);
			boolean isEmpty = joined == 0 && ringing == 0;
			boolean creatorAbsent = false;
			if (!isEmpty) {
				var creatorOpt = callParticipantRepository.findByCallIdAndUserId(callId, session.getCreatedByUserId());
				if (creatorOpt.isEmpty()) {
					creatorAbsent = true;
				} else {
					CallParticipant creator = creatorOpt.get();
					if (creator.getStatus() != ParticipantStatus.JOINED) {
						Instant leftRef = creator.getLeftAt() != null ? creator.getLeftAt() : creator.getUpdatedAt();
						creatorAbsent = leftRef == null || !leftRef.isAfter(cutoff);
					}
				}
			}

			if (isEmpty || creatorAbsent) {
				endCallInternal(session, session.getCreatedByUserId(), isEmpty ? "STALE_EMPTY" : "CREATOR_ABSENT_TIMEOUT");
				cleaned++;
			}
		}
		return cleaned;
	}

	/**
	 * Single paginated call history request for the merged Chats+Calls sidebar,
	 * including batch-resolved counterpart display names and avatars.
	 */
	public CallHistoryPageResponse getCallHistory(UUID actorUserId, int page, int size) {
		int safePage = Math.max(0, page);
		int safeSize = Math.min(50, Math.max(1, size));

		List<CallParticipant> myParticipations = callParticipantRepository.findByUserIdOrderByCreatedAtDesc(actorUserId);
		long missedCount = callParticipantRepository.countByUserIdAndStatus(actorUserId, ParticipantStatus.MISSED);
		long total = myParticipations.size();
		int from = Math.min(myParticipations.size(), safePage * safeSize);
		int to = Math.min(myParticipations.size(), from + safeSize);
		List<CallParticipant> slice = myParticipations.subList(from, to);

		if (slice.isEmpty()) {
			return new CallHistoryPageResponse(List.of(), safePage, safeSize, total, false, missedCount);
		}

		List<UUID> callIds = slice.stream().map(CallParticipant::getCallId).distinct().toList();
		java.util.Map<UUID, CallSession> sessionsById = new java.util.HashMap<>();
		for (CallSession s : callSessionRepository.findAllById(callIds)) {
			sessionsById.put(s.getId(), s);
		}

		java.util.Set<UUID> counterpartIds = new java.util.HashSet<>();
		for (CallParticipant p : slice) {
			CallSession s = sessionsById.get(p.getCallId());
			if (s == null) continue;
			UUID cp = s.getCreatedByUserId().equals(actorUserId) ? s.getRecipientUserId() : s.getCreatedByUserId();
			if (cp != null && !cp.equals(actorUserId)) {
				counterpartIds.add(cp);
			}
		}

		java.util.Map<UUID, com.circleup.call.client.FriendshipClient.UserDisplayProfile> profiles =
				friendshipClient != null ? friendshipClient.findUserProfiles(counterpartIds) : java.util.Map.of();

		List<CallHistoryItemResponse> items = new ArrayList<>();
		for (CallParticipant p : slice) {
			CallSession s = sessionsById.get(p.getCallId());
			if (s == null) continue;

			String direction;
			if (s.getCreatedByUserId().equals(actorUserId)) {
				direction = "OUTGOING";
			} else if (p.getStatus() == ParticipantStatus.MISSED) {
				direction = "MISSED";
			} else {
				direction = "INCOMING";
			}

			Instant started = s.getStartedAt();
			Instant ended = s.getEndedAt();
			long durationSeconds = (started != null && ended != null)
					? Math.max(0L, java.time.Duration.between(started, ended).getSeconds())
					: 0L;

			UUID counterpartId = s.getCreatedByUserId().equals(actorUserId) ? s.getRecipientUserId() : s.getCreatedByUserId();
			var profile = counterpartId != null ? profiles.get(counterpartId) : null;
			String counterpartName = profile != null && profile.fullName() != null
					? profile.fullName()
					: (s.getGroupId() != null ? "Group call" : "CircleUp user");
			String counterpartAvatar = profile != null ? profile.profileImage() : null;

			items.add(new CallHistoryItemResponse(
					s.getId(),
					s.getGroupId(),
					s.getConversationId(),
					s.getCreatedByUserId(),
					s.getCallType(),
					s.getStatus(),
					direction,
					started,
					ended,
					durationSeconds,
					counterpartId,
					counterpartName,
					counterpartAvatar
			));
		}

		boolean hasNext = to < myParticipations.size();
		return new CallHistoryPageResponse(items, safePage, safeSize, total, hasNext, missedCount);
	}

	/**
	 * Transitions genuinely unanswered RINGING invitations past their 45s ring timeout to MISSED,
	 * emits CALL_EXPIRED SSE events to stop ringing, and publishes CALL_MISSED notifications.
	 */
	public int expireTimedOutInvitations() {
		Instant now = Instant.now();
		List<CallParticipant> expired = callParticipantRepository
				.findByStatusAndRingExpiresAtLessThanEqual(ParticipantStatus.RINGING, now);
		int transitioned = 0;

		for (CallParticipant candidate : expired) {
			UUID callId = candidate.getCallId();
			UUID userId = candidate.getUserId();

			final boolean[] autoEnded = {false};
			CallSession missedSession = executeInTx(() -> {
				// Consistent lock order: call_sessions -> call_participants
				CallSession session = callSessionRepository.findByIdForUpdate(callId).orElse(null);
				if (session == null) {
					return null;
				}
				if (session.getStatus() != CallStatus.ACTIVE) {
					callParticipantRepository.cancelAllRingingForCall(callId, now);
					return null;
				}
				int updated = callParticipantRepository.markMissedIfExpiredRinging(callId, userId, now);
				if (updated == 0) {
					return null;
				}
				if (autoEndIfCallerAloneLocked(session, now)) {
					autoEnded[0] = true;
				}
				return session;
			});

			if (missedSession != null) {
				transitioned++;
				String groupIdStr = missedSession.getGroupId() != null ? missedSession.getGroupId().toString() : "";
				if (signalingService != null) {
					signalingService.sendToUser(userId, "CALL_EXPIRED", Map.of(
							"callId", callId.toString(),
							"groupId", groupIdStr,
							"status", ParticipantStatus.MISSED.name()
					));
					signalingService.sendToUser(missedSession.getCreatedByUserId(), "CALL_PARTICIPANT_UPDATED", Map.of(
							"callId", callId.toString(),
							"groupId", groupIdStr,
							"userId", userId.toString(),
							"status", ParticipantStatus.MISSED.name()
					));
					if (autoEnded[0]) {
						signalingService.sendToUser(missedSession.getCreatedByUserId(), "CALL_ENDED", Map.of(
								"callId", callId.toString(),
								"groupId", groupIdStr,
								"reason", "ALL_INVITEES_TERMINAL"
						));
					}
				}
				if (notificationPublisher != null) {
					notificationPublisher.publish(new NotificationPayload(
							userId.toString(),
							missedSession.getCreatedByUserId().toString(),
							NotificationType.CALL_MISSED,
							missedSession.isDirect() ? "Missed call" : "Missed group call",
							missedSession.isDirect() ? "You missed a direct call." : "You missed a group call.",
							NotificationReferenceType.CALL,
							callId.toString(),
							groupIdStr,
							"CALL_MISSED:" + callId + ":" + userId
					));
				}
				if (autoEnded[0]) {
					cleanupRoomQuietly(missedSession.getRoomName(), callId);
				}
			}
		}
		return transitioned;
	}

	@Transactional(readOnly = true)
	public List<IncomingCallResponse> getIncomingCalls(UUID userId) {
		Instant now = Instant.now();
		List<CallParticipant> ringing = callParticipantRepository.findByUserIdAndStatus(userId, ParticipantStatus.RINGING);
		List<IncomingCallResponse> results = new ArrayList<>();
		for (CallParticipant p : ringing) {
			if (p.getRingExpiresAt() != null && !p.getRingExpiresAt().isAfter(now)) {
				continue;
			}
			callSessionRepository.findById(p.getCallId())
					.filter(session -> session.getStatus() == CallStatus.ACTIVE)
					.ifPresent(session -> results.add(new IncomingCallResponse(
							session.getId(),
							session.getGroupId(),
							session.getGroupName(),
							session.getCreatedByUserId(),
							session.getCallType(),
							session.getStartedAt(),
							p.getRingExpiresAt()
					)));
		}
		return results;
	}

	@Transactional(readOnly = true)
	public CallSessionResponse getCall(UUID actorUserId, UUID callId) {
		CallSession session = requireCall(callId);
		assertCallAccess(session, actorUserId);
		List<CallParticipantResponse> participants = callParticipantRepository.findByCallIdOrderByJoinedAtAsc(callId)
				.stream().map(CallParticipantResponse::from).toList();
		return CallSessionResponse.from(session, participants);
	}

	@Transactional(readOnly = true)
	public List<CallSessionResponse> listGroupCalls(UUID actorUserId, UUID groupId) {
		assertGroupMember(groupId, actorUserId);
		return callSessionRepository.findByGroupIdOrderByCreatedAtDesc(groupId).stream()
				.map(session -> CallSessionResponse.from(
						session,
						callParticipantRepository.findByCallIdOrderByJoinedAtAsc(session.getId())
								.stream().map(CallParticipantResponse::from).toList()
				))
				.toList();
	}

	@Transactional(readOnly = true)
	public List<CallSessionResponse> listConversationCalls(UUID actorUserId, UUID conversationId) {
		List<CallSession> sessions = callSessionRepository.findByConversationIdOrderByCreatedAtDesc(conversationId);
		List<CallSessionResponse> results = new ArrayList<>();
		for (CallSession session : sessions) {
			if (session.isDirect()) {
				if (!actorUserId.equals(session.getCreatedByUserId()) && !actorUserId.equals(session.getRecipientUserId())) {
					throw new GroupAccessDeniedException("You are not a participant in this conversation's calls.");
				}
			} else if (session.getGroupId() != null) {
				assertGroupMember(session.getGroupId(), actorUserId);
			}
			List<CallParticipantResponse> participants = callParticipantRepository.findByCallIdOrderByJoinedAtAsc(session.getId())
					.stream().map(CallParticipantResponse::from).toList();
			results.add(CallSessionResponse.from(session, participants));
		}
		return results;
	}

	private void broadcastParticipantUpdate(CallSessionResponse sessionResp, UUID userId, ParticipantStatus status) {
		if (signalingService == null) {
			return;
		}
		List<UUID> targets = eligibleSignalingTargets(sessionResp.id());
		signalingService.sendToUsers(targets, "CALL_PARTICIPANT_UPDATED", Map.of(
				"callId", sessionResp.id().toString(),
				"groupId", sessionResp.groupId() != null ? sessionResp.groupId().toString() : "",
				"userId", userId.toString(),
				"status", status.name()
		));
	}

	private List<UUID> eligibleSignalingTargets(UUID callId) {
		return callParticipantRepository.findByCallIdAndStatusIn(callId, ELIGIBLE_SIGNALING_STATUSES).stream()
				.map(CallParticipant::getUserId)
				.distinct()
				.toList();
	}

	/**
	 * Auto-ends an ACTIVE call session when the caller is the only remaining JOINED participant
	 * and no invitee is still RINGING or JOINED. Must be called inside a transaction that already
	 * holds the {@code call_sessions} row lock via {@link #requireCallForUpdate(UUID)}.
	 */
	private boolean autoEndIfCallerAloneLocked(CallSession session, Instant now) {
		if (session == null || session.getStatus() != CallStatus.ACTIVE) {
			return false;
		}
		UUID callId = session.getId();
		List<CallParticipant> all = callParticipantRepository.findByCallIdOrderByJoinedAtAsc(callId);
		boolean anyRinging = false;
		boolean anyNonCallerJoined = false;
		boolean callerJoined = false;
		for (CallParticipant p : all) {
			if (p.getStatus() == ParticipantStatus.RINGING) {
				anyRinging = true;
			} else if (p.getStatus() == ParticipantStatus.JOINED) {
				if (p.getUserId().equals(session.getCreatedByUserId())) {
					callerJoined = true;
				} else {
					anyNonCallerJoined = true;
				}
			}
		}
		if (anyRinging || anyNonCallerJoined || (!callerJoined && all.isEmpty())) {
			return false;
		}
		int ended = callSessionRepository.endIfActive(callId, session.getCreatedByUserId(), now);
		if (ended == 0) {
			return false;
		}
		callParticipantRepository.leaveAllJoinedForCall(callId, now);
		callParticipantRepository.cancelAllRingingForCall(callId, now);
		return true;
	}

	/**
	 * Terminates any ACTIVE call whose duration exceeds the dynamic call.duration.max_minutes rule.
	 * Uses conditional endIfActive updates so concurrent end/leave calls remain race-safe.
	 */
	public int enforceMaxCallDuration() {
		if (platformRuleClient == null || !platformRuleClient.isEnabled()) {
			return 0;
		}
		var maxMinOpt = platformRuleClient.getOptionalLongRule("call.duration.max_minutes", null, null);
		if (maxMinOpt.isEmpty() || maxMinOpt.getAsLong() <= 0) {
			return 0;
		}
		Duration maxDuration = Duration.ofMinutes(maxMinOpt.getAsLong());
		Instant now = Instant.now();
		List<CallSession> activeSessions = callSessionRepository.findAllByStatus(CallStatus.ACTIVE);
		int endedCount = 0;
		for (CallSession session : activeSessions) {
			Instant startedAt = session.getStartedAt();
			if (startedAt == null || startedAt.plus(maxDuration).isAfter(now)) {
				continue;
			}
			UUID callId = session.getId();
			int updated = executeInTx(() -> {
				int rows = callSessionRepository.endIfActive(callId, session.getCreatedByUserId(), now);
				if (rows > 0) {
					callParticipantRepository.leaveAllJoinedForCall(callId, now);
					callParticipantRepository.cancelAllRingingForCall(callId, now);
				}
				return rows;
			});
			if (updated > 0) {
				endedCount++;
				cleanupRoomQuietly(session.getRoomName(), callId);
				if (signalingService != null) {
					List<UUID> targets = eligibleSignalingTargets(callId);
					signalingService.sendToUsers(targets, "CALL_ENDED", Map.of(
							"callId", callId.toString(),
							"groupId", session.getGroupId() != null ? session.getGroupId().toString() : "",
							"reason", "MAX_DURATION_REACHED"
					));
				}
			}
		}
		return endedCount;
	}

	private LiveKitClient.LiveKitAccessToken generateNamedParticipantToken(String roomName, UUID userId) {
		if (friendshipClient != null) {
			var profile = friendshipClient.findUserProfile(userId);
			if (profile != null && profile.isPresent()) {
				String fullName = profile.get().fullName();
				String avatarUrl = profile.get().profileImage();
				if ((fullName != null && !fullName.isBlank()) || (avatarUrl != null && !avatarUrl.isBlank())) {
					return liveKitClient.generateParticipantToken(roomName, userId, fullName, avatarUrl);
				}
			}
		}
		return liveKitClient.generateParticipantToken(roomName, userId);
	}

	private void cleanupRoomQuietly(String roomName, UUID callId) {
		try {
			liveKitClient.deleteRoom(roomName);
		} catch (RuntimeException ex) {
			log.warn("Best-effort LiveKit room cleanup failed for call={} room={} ({})",
					callId, roomName, ex.getClass().getSimpleName());
		}
	}

	private <T> T executeInTx(java.util.function.Supplier<T> action) {
		if (txTemplate == null) {
			return action.get();
		}
		return txTemplate.execute(status -> action.get());
	}

	private CallSession requireCall(UUID callId) {
		return callSessionRepository.findById(callId)
				.orElseThrow(() -> new ResourceNotFoundException("Call not found."));
	}

	private CallSession requireCallForUpdate(UUID callId) {
		return callSessionRepository.findByIdForUpdate(callId)
				.orElseThrow(() -> new ResourceNotFoundException("Call not found."));
	}

	private void assertGroupMember(UUID groupId, UUID userId) {
		if (!groupMembershipClient.isGroupMember(groupId, userId)) {
			throw new GroupAccessDeniedException("You are not a member of this group.");
		}
	}

	private void assertCallAccess(CallSession session, UUID userId) {
		if (session.isDirect()) {
			if (!userId.equals(session.getCreatedByUserId()) && !userId.equals(session.getRecipientUserId())) {
				throw new GroupAccessDeniedException("You are not a participant in this direct call.");
			}
			UUID other = userId.equals(session.getCreatedByUserId())
					? session.getRecipientUserId()
					: session.getCreatedByUserId();
			assertFriends(userId, other);
			return;
		}
		assertGroupMember(session.getGroupId(), userId);
	}

	private void assertFriends(UUID userA, UUID userB) {
		if (friendshipClient == null || !friendshipClient.areFriends(userA, userB)) {
			throw new GroupAccessDeniedException("Direct calls are allowed only between accepted friends.");
		}
	}
}
