import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { normalizeApiError } from '../../../shared/api/apiError';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { eventApi, mapGroupMembersToEventOptions } from '../api/eventApi';
import {
  CancelEventDialog,
  type CancelEventTarget,
} from '../components/CancelEventDialog';
import { EventDetailsModal } from '../components/EventDetailsModal';
import { EventFormModal } from '../components/EventFormModal';
import { EventList, type EventStatusFilter } from '../components/EventList';
import { EventSummaryBar } from '../components/EventSummaryBar';
import type {
  CreateEventRequest,
  EventMemberOption,
  EventResponse,
  EventRsvpResponse,
  EventSummaryResponse,
  GroupDetailsRecord,
  GroupSummaryOption,
  RsvpStatus,
  UpdateEventRequest,
} from '../types/event';
import { formatApiErrorSummary, isValidUuid } from '../utils/validation';
import '../styles/events.css';

export interface EventsPageProps {
  /** Optional group ID supplied by parent Group feature/route integration. */
  groupId?: string;
  /** Optional group members supplied by parent Group/User context. */
  members?: readonly EventMemberOption[];
  /** Optional current user ID override; defaults to authenticated user ID when signed in. */
  currentUserId?: string;
  /** When embedded inside a Circle tab, hides the redundant page heading. */
  embedded?: boolean;
}

export function EventsPage({
  groupId: propGroupId,
  members: propMembers,
  currentUserId: propCurrentUserId,
  embedded = false,
}: EventsPageProps) {
  const { groupId: paramGroupId } = useParams<{ groupId?: string }>();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();

  const resolvedContextGroupId =
    (propGroupId ?? paramGroupId ?? searchParams.get('groupId') ?? '').trim();
  const effectiveCurrentUserId =
    (propCurrentUserId ?? user?.id ?? '').trim() || undefined;

  const [submittedGroupId, setSubmittedGroupId] = useState('');
  const [statusFilter, setStatusFilter] = useState<EventStatusFilter>('ALL');
  const [reloadNonce, setReloadNonce] = useState(0);

  // Read-only Group Service integration state with graceful local-dev fallback
  const [groupsState, setGroupsState] = useState<{
    memberUserId: string;
    items: GroupSummaryOption[];
    unavailable: boolean;
  }>({
    memberUserId: '',
    items: [],
    unavailable: false,
  });

  const [groupDetailsState, setGroupDetailsState] = useState<{
    groupId: string;
    details: GroupDetailsRecord | null;
  }>({
    groupId: '',
    details: null,
  });

  const activeGroupId = isValidUuid(resolvedContextGroupId)
    ? resolvedContextGroupId
    : submittedGroupId;
  const activeLoadKey = activeGroupId ? `${activeGroupId}#${reloadNonce}` : '';

  const [eventsState, setEventsState] = useState<{
    loadKey: string;
    groupId: string;
    items: EventSummaryResponse[];
    error: string | null;
  }>({
    loadKey: '',
    groupId: '',
    items: [],
    error: null,
  });

  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'edit'>('create');
  const [editingEvent, setEditingEvent] = useState<EventResponse | null>(null);
  const [isLoadingEdit, setIsLoadingEdit] = useState(false);
  const [editLoadError, setEditLoadError] = useState<string | null>(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const [formSubmitError, setFormSubmitError] = useState<string | null>(null);

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsEvent, setDetailsEvent] = useState<EventResponse | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  const [myRsvp, setMyRsvp] = useState<EventRsvpResponse | null>(null);
  const [eventRsvps, setEventRsvps] = useState<EventRsvpResponse[]>([]);
  const [isLoadingRsvps, setIsLoadingRsvps] = useState(false);
  const [rsvpLoadError, setRsvpLoadError] = useState<string | null>(null);
  const [isSubmittingRsvp, setIsSubmittingRsvp] = useState(false);
  const [rsvpSubmitError, setRsvpSubmitError] = useState<string | null>(null);

  const [cancellingTarget, setCancellingTarget] =
    useState<CancelEventTarget | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Load signed-in user's groups when no groupId is supplied by route/props.
  useEffect(() => {
    if (!effectiveCurrentUserId || resolvedContextGroupId) {
      return;
    }

    let cancelled = false;
    const targetMemberId = effectiveCurrentUserId;

    eventApi
      .listGroupsForMember(targetMemberId)
      .then((groups) => {
        if (!cancelled) {
          const list = Array.isArray(groups) ? groups : [];
          setGroupsState({
            memberUserId: targetMemberId,
            items: list,
            unavailable: false,
          });
          if (list.length > 0 && !submittedGroupId) {
            setSubmittedGroupId(list[0].groupId);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGroupsState({
            memberUserId: targetMemberId,
            items: [],
            unavailable: true,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveCurrentUserId, resolvedContextGroupId]);

  // Load group details & members when activeGroupId changes and members were not passed by props.
  useEffect(() => {
    if (
      propMembers !== undefined ||
      !activeGroupId ||
      !isValidUuid(activeGroupId) ||
      !effectiveCurrentUserId
    ) {
      return;
    }

    let cancelled = false;
    const targetGroupId = activeGroupId;

    eventApi
      .getGroupDetails(targetGroupId)
      .then((groupDetails) => {
        if (!cancelled) {
          setGroupDetailsState({
            groupId: targetGroupId,
            details: groupDetails,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGroupDetailsState({
            groupId: targetGroupId,
            details: null,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [propMembers, activeGroupId, effectiveCurrentUserId]);

  // Fetch events for active group.
  useEffect(() => {
    if (!activeGroupId || !isValidUuid(activeGroupId)) {
      return;
    }

    let cancelled = false;
    const targetGroupId = activeGroupId;
    const targetLoadKey = activeLoadKey;

    eventApi
      .listByGroup(targetGroupId)
      .then((data) => {
        if (!cancelled) {
          setEventsState({
            loadKey: targetLoadKey,
            groupId: targetGroupId,
            items: data,
            error: null,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const apiError = normalizeApiError(err);
          setEventsState({
            loadKey: targetLoadKey,
            groupId: targetGroupId,
            items: [],
            error: formatApiErrorSummary(apiError),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeGroupId, activeLoadKey]);

  const resolvedGroupDetails =
    groupDetailsState.groupId === activeGroupId ? groupDetailsState.details : null;

  const effectiveMembers: readonly EventMemberOption[] | undefined =
    propMembers !== undefined
      ? propMembers
      : resolvedGroupDetails
        ? mapGroupMembersToEventOptions(resolvedGroupDetails.members)
        : undefined;

  const availableGroups =
    effectiveCurrentUserId && groupsState.memberUserId === effectiveCurrentUserId
      ? groupsState.items
      : [];

  const groupDirectoryUnavailable =
    Boolean(effectiveCurrentUserId) &&
    groupsState.memberUserId === effectiveCurrentUserId &&
    groupsState.unavailable;

  const isLoadingGroups =
    Boolean(effectiveCurrentUserId) &&
    !resolvedContextGroupId &&
    groupsState.memberUserId !== effectiveCurrentUserId;

  const events =
    activeGroupId && eventsState.groupId === activeGroupId
      ? eventsState.items
      : [];
  const listError =
    activeGroupId && eventsState.groupId === activeGroupId
      ? eventsState.error
      : null;
  const isLoadingList = Boolean(
    activeGroupId && eventsState.loadKey !== activeLoadKey,
  );

  const isCurrentUserGroupOwner = Boolean(
    effectiveCurrentUserId &&
      effectiveMembers?.some(
        (m) =>
          m.id.toLowerCase() === effectiveCurrentUserId.toLowerCase() &&
          m.role === 'OWNER',
      ),
  );

  const canManageDetailsEvent = (() => {
    if (!detailsEvent || detailsEvent.status === 'CANCELLED') {
      return false;
    }
    if (
      effectiveCurrentUserId &&
      detailsEvent.createdByUserId.toLowerCase() ===
        effectiveCurrentUserId.toLowerCase()
    ) {
      return true;
    }
    if (isCurrentUserGroupOwner) {
      return true;
    }
    // When Group Service membership details are unavailable in standalone/local dev,
    // keep management controls accessible so backend remains the source of truth.
    return effectiveMembers === undefined;
  })();

  function triggerReload() {
    setReloadNonce((n) => n + 1);
  }

  function handleSelectGroupFromDropdown(nextGroupId: string) {
    setFeedbackNotice(null);
    if (nextGroupId && nextGroupId === activeGroupId) {
      triggerReload();
    } else {
      setSubmittedGroupId(nextGroupId);
    }
  }

  function handleOpenCreate() {
    setFormMode('create');
    setEditingEvent(null);
    setIsLoadingEdit(false);
    setEditLoadError(null);
    setFormSubmitError(null);
    setFormOpen(true);
  }

  async function handleOpenEdit(eventId: string) {
    setDetailsOpen(false);
    setFormMode('edit');
    setEditingEvent(null);
    setEditLoadError(null);
    setFormSubmitError(null);
    setIsLoadingEdit(true);
    setFormOpen(true);

    try {
      const loaded = await eventApi.getById(eventId);
      setEditingEvent(loaded);
    } catch (err) {
      const apiError = normalizeApiError(err);
      setEditLoadError(formatApiErrorSummary(apiError));
    } finally {
      setIsLoadingEdit(false);
    }
  }

  async function handleCreateSubmit(payload: CreateEventRequest) {
    setIsSubmittingForm(true);
    setFormSubmitError(null);
    try {
      const created = await eventApi.create(payload);
      setFormOpen(false);
      setFeedbackNotice(`Created event "${created.title}".`);
      if (created.groupId === activeGroupId) {
        triggerReload();
      } else {
        setSubmittedGroupId(created.groupId);
      }
    } catch (err) {
      const apiError = normalizeApiError(err);
      setFormSubmitError(formatApiErrorSummary(apiError));
    } finally {
      setIsSubmittingForm(false);
    }
  }

  async function handleUpdateSubmit(
    eventId: string,
    payload: UpdateEventRequest,
  ) {
    setIsSubmittingForm(true);
    setFormSubmitError(null);
    try {
      const updated = await eventApi.update(eventId, payload);
      setFormOpen(false);
      setFeedbackNotice(`Updated event "${updated.title}".`);
      if (detailsEvent?.id === updated.id) {
        setDetailsEvent(updated);
      }
      if (updated.groupId === activeGroupId) {
        triggerReload();
      }
    } catch (err) {
      const apiError = normalizeApiError(err);
      setFormSubmitError(formatApiErrorSummary(apiError));
    } finally {
      setIsSubmittingForm(false);
    }
  }

  async function loadRsvpData(eventId: string) {
    setIsLoadingRsvps(true);
    setRsvpLoadError(null);
    try {
      const [rsvps, mine] = await Promise.all([
        eventApi.listRsvps(eventId),
        eventApi.getMyRsvp(eventId),
      ]);
      setEventRsvps(rsvps);
      setMyRsvp(mine);
    } catch (err) {
      const apiError = normalizeApiError(err);
      setRsvpLoadError(formatApiErrorSummary(apiError));
      setEventRsvps([]);
      setMyRsvp(null);
    } finally {
      setIsLoadingRsvps(false);
    }
  }

  async function handleOpenDetails(eventId: string) {
    setDetailsOpen(true);
    setDetailsEvent(null);
    setDetailsError(null);
    setIsLoadingDetails(true);
    setMyRsvp(null);
    setEventRsvps([]);
    setRsvpLoadError(null);
    setRsvpSubmitError(null);

    try {
      const loaded = await eventApi.getById(eventId);
      setDetailsEvent(loaded);
      setIsLoadingDetails(false);
      await loadRsvpData(eventId);
    } catch (err) {
      const apiError = normalizeApiError(err);
      setDetailsError(formatApiErrorSummary(apiError));
      setIsLoadingDetails(false);
    }
  }

  async function handleSubmitRsvp(status: RsvpStatus) {
    if (!detailsEvent) {
      return;
    }

    setIsSubmittingRsvp(true);
    setRsvpSubmitError(null);
    try {
      const saved = await eventApi.submitRsvp(detailsEvent.id, { status });
      setMyRsvp(saved);
      const updatedList = await eventApi.listRsvps(detailsEvent.id);
      setEventRsvps(updatedList);
      setFeedbackNotice(`RSVP updated to "${status}" for "${detailsEvent.title}".`);
    } catch (err) {
      const apiError = normalizeApiError(err);
      setRsvpSubmitError(formatApiErrorSummary(apiError));
    } finally {
      setIsSubmittingRsvp(false);
    }
  }

  function handleOpenCancelDialog(target: CancelEventTarget) {
    setCancelError(null);
    setCancellingTarget(target);
  }

  async function handleConfirmCancelEvent() {
    if (!cancellingTarget) {
      return;
    }

    setIsCancelling(true);
    setCancelError(null);
    try {
      const cancelledEvent = await eventApi.cancel(cancellingTarget.id);
      setCancellingTarget(null);
      if (detailsEvent?.id === cancelledEvent.id) {
        setDetailsEvent(cancelledEvent);
      }
      setFeedbackNotice(`Cancelled event "${cancelledEvent.title}".`);
      if (activeGroupId) {
        triggerReload();
      }
    } catch (err) {
      const apiError = normalizeApiError(err);
      setCancelError(formatApiErrorSummary(apiError));
    } finally {
      setIsCancelling(false);
    }
  }

  return (
    <div className="cu-events-page">
      {!embedded ? (
        <header className="cu-events-header">
          <div>
            <h1 className="cu-events-title">
              {resolvedGroupDetails
                ? `${resolvedGroupDetails.name} — Events`
                : 'Group Events'}
            </h1>
            <p className="cu-muted cu-events-subtitle">
              Schedule group events, collect RSVPs, and track attendee capacity.
            </p>
          </div>
          <button
            type="button"
            className="cu-btn cu-btn--primary"
            onClick={handleOpenCreate}
          >
            Create Event
          </button>
        </header>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="cu-btn cu-btn--primary cu-btn--sm"
            onClick={handleOpenCreate}
          >
            Create Event
          </button>
        </div>
      )}

      {!resolvedContextGroupId && (
        <section className="cu-card" aria-label="Group selection">
          <div className="cu-events-section-stack">
            <div className="cu-events-field">
              <label className="cu-events-label" htmlFor="events-group-select">
                Select Group
              </label>
              <select
                id="events-group-select"
                className="cu-events-select"
                value={
                  availableGroups.some((g) => g.groupId === activeGroupId)
                    ? activeGroupId
                    : ''
                }
                disabled={availableGroups.length === 0}
                onChange={(e) => handleSelectGroupFromDropdown(e.target.value)}
              >
                <option value="">
                  {availableGroups.length > 0
                    ? 'Choose one of your groups...'
                    : groupDirectoryUnavailable
                      ? 'Groups are temporarily unavailable'
                      : 'No groups available yet'}
                </option>
                {availableGroups.map((group) => (
                  <option key={group.groupId} value={group.groupId}>
                    {group.name}
                  </option>
                ))}
              </select>
              {groupDirectoryUnavailable && (
                <p className="cu-events-hint">
                  Group directory is currently unavailable. Please try again later.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {feedbackNotice && (
        <StatusNotice title="Success" message={feedbackNotice} tone="neutral" />
      )}

      {listError && (
        <StatusNotice
          title="Unable to Load Group Events"
          message={listError}
          tone="danger"
        />
      )}

      <EventSummaryBar
        events={events}
        hasGroupSelected={Boolean(activeGroupId)}
        onCreateEvent={handleOpenCreate}
      />

      <EventList
        events={events}
        statusFilter={statusFilter}
        isLoading={isLoadingList}
        hasGroupSelected={Boolean(activeGroupId)}
        canManageGroupEvents
        onFilterChange={setStatusFilter}
        onView={(id) => {
          void handleOpenDetails(id);
        }}
        onEdit={(id) => {
          void handleOpenEdit(id);
        }}
        onCancelEvent={handleOpenCancelDialog}
        onCreateEvent={handleOpenCreate}
      />

      <EventFormModal
        isOpen={formOpen}
        mode={formMode}
        initialGroupId={activeGroupId}
        initialEvent={editingEvent}
        availableGroups={availableGroups}
        isLoadingGroups={isLoadingGroups}
        groupsUnavailable={groupDirectoryUnavailable}
        selectedGroupName={resolvedGroupDetails?.name}
        isLoadingInitial={isLoadingEdit}
        loadError={editLoadError}
        submitError={formSubmitError}
        isSubmitting={isSubmittingForm}
        onClose={() => {
          if (!isSubmittingForm) {
            setFormOpen(false);
          }
        }}
        onCreate={handleCreateSubmit}
        onUpdate={handleUpdateSubmit}
      />

      <EventDetailsModal
        isOpen={detailsOpen}
        isLoading={isLoadingDetails}
        error={detailsError}
        event={detailsEvent}
        myRsvp={myRsvp}
        rsvps={eventRsvps}
        isLoadingRsvps={isLoadingRsvps}
        rsvpLoadError={rsvpLoadError}
        isSubmittingRsvp={isSubmittingRsvp}
        rsvpSubmitError={rsvpSubmitError}
        members={effectiveMembers}
        currentUserId={effectiveCurrentUserId}
        canManageEvent={canManageDetailsEvent}
        onClose={() => setDetailsOpen(false)}
        onEdit={(id) => {
          void handleOpenEdit(id);
        }}
        onCancelEvent={handleOpenCancelDialog}
        onSubmitRsvp={handleSubmitRsvp}
      />

      <CancelEventDialog
        event={cancellingTarget}
        isCancelling={isCancelling}
        error={cancelError}
        onDismiss={() => {
          if (!isCancelling) {
            setCancellingTarget(null);
          }
        }}
        onConfirm={() => {
          void handleConfirmCancelEvent();
        }}
      />
    </div>
  );
}
