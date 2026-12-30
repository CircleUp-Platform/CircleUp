import { useEffect, useState } from 'react';
import { useAuth } from '../../../app/providers/authContext';
import { groupsApi } from '../../groups/api/groupsApi';
import type { GroupSummary } from '../../groups/types';
import { EmptyState } from '../../../shared/components/EmptyState';
import { MapPinIcon } from '../../../shared/components/Icons';
import { PageHeader } from '../../../shared/components/PageHeader';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { LiveLocationMap } from '../components/LiveLocationMap';
import { LiveMemberList } from '../components/LiveMemberList';
import { LocationGroupSelector } from '../components/LocationGroupSelector';
import { LocationShareControls } from '../components/LocationShareControls';
import { useLocationSharing } from '../hooks/useLocationSharing';

export interface LocationPageProps {
  groupId?: string;
  embedded?: boolean;
}

export function LocationPage({ groupId: propGroupId, embedded = false }: LocationPageProps = {}) {
  const { user } = useAuth();
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(propGroupId ?? null);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [focusRequestId, setFocusRequestId] = useState(0);
  const [groupsLoading, setGroupsLoading] = useState(!propGroupId && Boolean(user?.id));
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [previousUserId, setPreviousUserId] = useState(user?.id ?? null);

  if (previousUserId !== (user?.id ?? null)) {
    setPreviousUserId(user?.id ?? null);
    setGroups([]);
    setSelectedGroupId(propGroupId ?? null);
    setGroupsLoading(!propGroupId && Boolean(user?.id));
    setGroupsError(null);
  }

  useEffect(() => {
    if (propGroupId || !user?.id) {
      return;
    }

    let cancelled = false;

    void groupsApi
      .listGroupsForMember(user.id)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setGroups(result);
        setSelectedGroupId((prev) =>
          prev && result.some((g) => g.groupId === prev)
            ? prev
            : (result[0]?.groupId ?? null),
        );
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        const message =
          err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
            ? err.message
            : 'Unable to load your groups.';
        setGroupsError(message);
      })
      .finally(() => {
        if (!cancelled) {
          setGroupsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [propGroupId, user?.id]);

  const activeGroupId = propGroupId ?? selectedGroupId;

  const {
    session,
    liveLocations,
    isLoading,
    isSharing,
    isConnected,
    error,
    startSharing,
    stopSharing,
    refreshLocations,
  } = useLocationSharing({ groupId: activeGroupId });

  const activeSelectedMemberId =
    selectedMemberId && liveLocations.some((m) => m.userId === selectedMemberId)
      ? selectedMemberId
      : null;

  const handleSelectMember = (memberUserId: string) => {
    setSelectedMemberId(memberUserId);
    setFocusRequestId((prev) => prev + 1);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {!embedded && (
        <PageHeader
          title="Location Sharing"
          subtitle="Share your live presence with a group for a limited time."
        />
      )}

      {!propGroupId && groupsError && (
        <StatusNotice
          tone="danger"
          title="Could not load groups"
          message={groupsError}
        />
      )}

      {!propGroupId && groupsLoading ? (
        <StatusNotice
          title="Loading groups"
          message="Fetching your CircleUp groups..."
        />
      ) : !propGroupId && groups.length === 0 ? (
        <EmptyState
          icon={<MapPinIcon />}
          title="Join a group to share location"
          description="Location sharing is scoped to group members. Create or join a group first."
        />
      ) : (
        <>
          {!propGroupId && (
            <LocationGroupSelector
              groups={groups}
              selectedGroupId={activeGroupId}
              onSelectGroup={(nextGroupId) => {
                setSelectedGroupId(nextGroupId);
                setSelectedMemberId(null);
              }}
              disabled={groupsLoading}
            />
          )}

          <LocationShareControls
            session={session}
            isSharing={isSharing}
            isConnected={isConnected}
            isLoading={isLoading}
            disabled={!activeGroupId}
            onStartSharing={startSharing}
            onStopSharing={stopSharing}
            onRefresh={refreshLocations}
          />

          {error && (
            <StatusNotice
              tone="warning"
              title="Location sharing notice"
              message={error}
            />
          )}

          <LiveLocationMap
            members={liveLocations}
            currentUserId={user?.id ?? null}
            selectedUserId={activeSelectedMemberId}
            focusRequestId={focusRequestId}
            onSelectMember={handleSelectMember}
          />

          <LiveMemberList
            members={liveLocations}
            currentUserId={user?.id ?? null}
            isLoading={isLoading}
            selectedUserId={activeSelectedMemberId}
            onSelectMember={handleSelectMember}
          />
        </>
      )}
    </div>
  );
}
