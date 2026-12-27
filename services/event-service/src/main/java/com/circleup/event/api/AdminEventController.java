package com.circleup.event.api;

import com.circleup.event.api.dto.AdminEventDetailResponse;
import com.circleup.event.api.dto.AdminEventPageResponse;
import com.circleup.event.api.dto.AdminEventSummaryResponse;
import com.circleup.event.service.AdminEventService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/**
 * Read-only platform-wide event oversight endpoints restricted to ROLE_ADMIN.
 * Caller role is derived strictly from the validated JWT authentication context.
 */
@RestController
@RequestMapping("/api/events/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminEventController {

    private static final String ROLE_ADMIN = "ROLE_ADMIN";

    private final AdminEventService adminEventService;

    public AdminEventController(AdminEventService adminEventService) {
        this.adminEventService = adminEventService;
    }

    @GetMapping
    public ResponseEntity<AdminEventPageResponse> listEvents(
            @RequestParam(required = false) String groupId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "desc") String sort,
            Authentication authentication
    ) {
        return ResponseEntity.ok(adminEventService.listEvents(
                isAdmin(authentication),
                groupId,
                status,
                search,
                from,
                to,
                page,
                size,
                sort
        ));
    }

    @GetMapping("/summary")
    public ResponseEntity<AdminEventSummaryResponse> getEventSummary(Authentication authentication) {
        return ResponseEntity.ok(adminEventService.getEventSummary(isAdmin(authentication)));
    }

    @GetMapping("/{eventId}")
    public ResponseEntity<AdminEventDetailResponse> getEventById(
            @PathVariable UUID eventId,
            Authentication authentication
    ) {
        return ResponseEntity.ok(adminEventService.getEventById(isAdmin(authentication), eventId));
    }

    private static boolean isAdmin(Authentication authentication) {
        return authentication != null && authentication.getAuthorities().stream()
                .anyMatch(authority -> ROLE_ADMIN.equals(authority.getAuthority()));
    }
}
