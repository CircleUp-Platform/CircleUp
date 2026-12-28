export type AuditOutcome = 'SUCCESS' | 'FAILURE';

export const AUDIT_OUTCOMES: AuditOutcome[] = ['SUCCESS', 'FAILURE'];

export const AUDIT_EVENT_TYPES = [
  'USER_REGISTERED',
  'LOGIN_SUCCESS',
  'LOGIN_FAILURE',
  'LOGOUT_SUCCESS',
  'REFRESH_TOKEN_SUCCESS',
  'REFRESH_TOKEN_REUSE_DETECTED',
  'PASSWORD_CHANGED',
  'PASSWORD_RESET_REQUESTED',
  'PASSWORD_RESET_SUCCESS',
  'EMAIL_VERIFICATION_SUCCESS',
  'EMAIL_VERIFICATION_FAILURE',
  'EMAIL_VERIFICATION_RESENT',
  'ACCOUNT_DISABLED_LOGIN_ATTEMPT',
  'RATE_LIMIT_EXCEEDED',
  'ADMIN_USER_LISTED',
  'ADMIN_USER_DETAILS_VIEWED',
  'ADMIN_USER_ENABLED',
  'ADMIN_USER_DISABLED',
  'ADMIN_USER_ROLE_CHANGED',
  'ADMIN_ACTION_DENIED',
  'ADMIN_BOOTSTRAP_COMPLETED',
  'TOKEN_VERSION_INCREMENTED',
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number] | string;

export interface AdminAuditLogResponse {
  id: string;
  userId: string | null;
  eventType: AuditEventType;
  outcome: AuditOutcome;
  eventTimestamp: string;
  correlationId: string | null;
  sourceIp: string | null;
  userAgent: string | null;
  metadata: string | null;
}

export interface AdminAuditLogPageResponse {
  items: AdminAuditLogResponse[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface ListAuditLogsParams {
  eventType?: string;
  actorId?: string;
  outcome?: AuditOutcome;
  from?: string;
  to?: string;
  page?: number;
  size?: number;
  sort?: 'desc' | 'asc';
}
