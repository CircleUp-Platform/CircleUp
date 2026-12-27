package com.circleup.auth.dto;

import com.circleup.auth.model.GuardianConsent;
import com.circleup.auth.model.GuardianConsentAction;
import com.circleup.auth.model.GuardianConsentAuditLog;
import com.circleup.auth.model.GuardianConsentStatus;
import com.circleup.auth.model.GuardianRelationship;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

/**
 * Privacy-safe DTOs for guardian consent review and internal age-eligibility resolution.
 * Never expose raw date of birth, raw guardian email, or password/ID material.
 */
public final class GuardianConsentDtos {

	private GuardianConsentDtos() {
	}

	public record GuardianConsentResponse(
			UUID id,
			UUID minorUserId,
			String guardianContactMasked,
			GuardianRelationship guardianRelationship,
			GuardianConsentStatus status,
			String contactConfirmationStatus,
			Instant contactConfirmedAt,
			String legalVerificationStatus,
			int emailSendCount,
			Instant lastEmailSentAt,
			String verificationMethod,
			String verificationEvidenceRef,
			String policyVersion,
			Instant consentedAt,
			Instant revokedAt,
			Instant expiresAt,
			Instant createdAt,
			Instant updatedAt
	) {
		public static GuardianConsentResponse from(GuardianConsent c) {
			return new GuardianConsentResponse(
					c.getId(),
					c.getMinorUserId(),
					c.getGuardianContactMasked(),
					c.getGuardianRelationship(),
					c.getStatus(),
					c.getContactConfirmationStatus(),
					c.getContactConfirmedAt(),
					c.getLegalVerificationStatus(),
					c.getEmailSendCount(),
					c.getLastEmailSentAt(),
					c.getVerificationMethod(),
					c.getVerificationEvidenceRef(),
					c.getPolicyVersion(),
					c.getConsentedAt(),
					c.getRevokedAt(),
					c.getExpiresAt(),
					c.getCreatedAt(),
					c.getUpdatedAt()
			);
		}
	}

	public record GuardianConsentAuditResponse(
			UUID id,
			UUID consentId,
			UUID minorUserId,
			GuardianConsentAction action,
			GuardianConsentStatus previousStatus,
			GuardianConsentStatus newStatus,
			UUID actorUserId,
			String policyVersion,
			String note,
			Instant createdAt
	) {
		public static GuardianConsentAuditResponse from(GuardianConsentAuditLog a) {
			return new GuardianConsentAuditResponse(
					a.getId(),
					a.getConsentId(),
					a.getMinorUserId(),
					a.getAction(),
					a.getPreviousStatus(),
					a.getNewStatus(),
					a.getActorUserId(),
					a.getPolicyVersion(),
					a.getNote(),
					a.getCreatedAt()
			);
		}
	}

	public record GuardianConsentSummaryResponse(
			long pending,
			long verified,
			long rejected,
			long revoked,
			long expired,
			String policyVersion
	) {
	}

	public record VerifyGuardianConsentRequest(
			@NotBlank(message = "Verification evidence reference is required before marking consent as VERIFIED.")
			@Size(min = 6, max = 255, message = "Verification evidence reference must be between 6 and 255 characters.")
			String verificationEvidenceRef,
			@Size(max = 500, message = "Note must not exceed 500 characters.")
			String note
	) {
	}

	public record ConsentActionRequest(
			@Size(max = 500, message = "Note must not exceed 500 characters.")
			String note
	) {
	}

	/**
	 * Internal-only age/consent eligibility payload returned to Group Service.
	 * Never contains raw date of birth or guardian contact details.
	 */
	public record UserEligibilityResponse(
			UUID userId,
			boolean hasDob,
			Integer ageYears,
			boolean isMinor,
			String guardianConsentStatus
	) {
	}

	/**
	 * Minimal public guardian confirmation notice — never reveals minor email, DOB, or guardian contact.
	 */
	public record GuardianTokenInspectResponse(
			boolean valid,
			String status,
			String guardianRelationship,
			String policyVersion,
			Instant expiresAt,
			String consentNotice
	) {
	}

	public record GuardianTokenRespondRequest(
			@NotBlank(message = "Confirmation token is required.")
			@Size(max = 256, message = "Token is invalid.")
			String token,
			@NotBlank(message = "Decision is required (CONFIRM or DECLINE).")
			String decision
	) {
	}

	public record GuardianTokenRespondResponse(
			String status,
			String contactConfirmationStatus,
			String legalVerificationStatus,
			String message
	) {
	}

	public record ResendGuardianConsentRequest(
			@NotBlank(message = "Minor account email is required.")
			@Size(max = 255)
			String minorEmail,
			@NotBlank(message = "Guardian email is required.")
			@Size(max = 255)
			String guardianEmail
	) {
	}
}
