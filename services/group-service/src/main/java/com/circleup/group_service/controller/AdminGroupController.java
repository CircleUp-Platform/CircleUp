package com.circleup.group_service.controller;

import com.circleup.group_service.dto.AdminGroupPageResponseDTO;
import com.circleup.group_service.dto.AdminGroupSummaryDTO;
import com.circleup.group_service.dto.GroupResponseDTO;
import com.circleup.group_service.service.AdminGroupService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Read-only platform-wide group oversight endpoints restricted to ROLE_ADMIN.
 * Caller identity and role are always derived from the validated JWT authentication context.
 */
@RestController
@RequestMapping("/api/groups/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminGroupController {

    private static final String ROLE_ADMIN = "ROLE_ADMIN";

    private final AdminGroupService adminGroupService;

    public AdminGroupController(AdminGroupService adminGroupService) {
        this.adminGroupService = adminGroupService;
    }

    @GetMapping
    public ResponseEntity<AdminGroupPageResponseDTO> listGroups(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "desc") String sort,
            Authentication authentication
    ) {
        return ResponseEntity.ok(
                adminGroupService.listGroups(isAdmin(authentication), search, status, page, size, sort)
        );
    }

    @GetMapping("/summary")
    public ResponseEntity<AdminGroupSummaryDTO> getGroupSummary(Authentication authentication) {
        return ResponseEntity.ok(adminGroupService.getGroupSummary(isAdmin(authentication)));
    }

    @GetMapping("/{groupId}")
    public ResponseEntity<GroupResponseDTO> getGroupById(
            @PathVariable String groupId,
            Authentication authentication
    ) {
        return ResponseEntity.ok(adminGroupService.getGroupById(isAdmin(authentication), groupId));
    }

    private static boolean isAdmin(Authentication authentication) {
        return authentication != null && authentication.getAuthorities().stream()
                .anyMatch(authority -> ROLE_ADMIN.equals(authority.getAuthority()));
    }
}
