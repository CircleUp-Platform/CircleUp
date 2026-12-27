export type EventStatus = 'SCHEDULED' | 'CANCELLED';

export const EVENT_STATUS_OPTIONS: { value: EventStatus; label: string }[] = [
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export interface AdminEventItemResponse {
  id: string;
  groupId: string;
  title: string;
  location: string | null;
  startTime: string;
  endTime: string | null;
  rsvpDeadline: string | null;
  maxAttendees: number | null;
  createdByUserId: string;
  status: EventStatus | string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminEventPageResponse {
  items: AdminEventItemResponse[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface RsvpSummary {
  goingCount: number;
  maybeCount: number;
  notGoingCount: number;
  totalCount: number;
}

export interface AdminEventDetailResponse {
  id: string;
  groupId: string;
  title: string;
  description: string | null;
  location: string | null;
  startTime: string;
  endTime: string | null;
  rsvpDeadline: string | null;
  maxAttendees: number | null;
  createdByUserId: string;
  status: EventStatus | string;
  createdAt: string;
  updatedAt: string;
  rsvpSummary: RsvpSummary;
}

export interface AdminEventSummaryResponse {
  totalEvents: number;
  upcomingEvents: number;
  cancelledEvents: number;
}

export type EventSortDirection = 'desc' | 'asc';

export interface ListAdminEventsParams {
  groupId?: string;
  status?: EventStatus;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  size?: number;
  sort?: EventSortDirection;
}
