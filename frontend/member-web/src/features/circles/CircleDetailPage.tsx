import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../app/providers/authContext';
import { StatusNotice } from '../../shared/components/StatusNotice';
import { chatApi } from '../chat/api/chatApi';
import type { MessageResponse } from '../chat/types/chat';
import { EventsPage } from '../events';
import { eventApi } from '../events/api/eventApi';
import type { EventSummaryResponse } from '../events/types/event';
import { ExpensesPage } from '../expenses';
import { expenseApi } from '../expenses/api/expenseApi';
import type { DebtTransferResponse } from '../expenses/types/expense';
import { groupsApi } from '../groups/api/groupsApi';
import { GroupPhoto } from '../groups/components/GroupPhoto';
import type { GroupDetails } from '../groups/types';
import { LocationPage } from '../location/pages/LocationPage';
import { mediaApi } from '../media/api/mediaApi';
import { MediaAlbumsPage } from '../media/pages/MediaAlbumsPage';
import { fetchUsersBatch } from '../profile/api/profileApi';
import { AddMemberDialog } from './AddMemberDialog';
import { CircleOverview } from './CircleOverview';
import { coverForGroup } from './CirclesPage';
import { EditCircleDialog } from './EditCircleDialog';

type CircleTab = 'overview' | 'chat' | 'photos' | 'expenses' | 'events' | 'location';

export function CircleDetailPage() {
  const { groupId = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState<CircleTab>('overview');
  const [group, setGroup] = useState<GroupDetails | null>(null);
  const [memberInfoMap, setMemberInfoMap] = useState<Map<string, { name: string; avatar: string | null }>>(new Map());
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [latestMessages, setLatestMessages] = useState<MessageResponse[]>([]);
  const [nextEvent, setNextEvent] = useState<EventSummaryResponse | null>(null);
  const [myBalance, setMyBalance] = useState<number>(0);
  const [whoOwesWhom, setWhoOwesWhom] = useState<DebtTransferResponse[]>([]);
  const [photoThumbs, setPhotoThumbs] = useState<Array<{ id: string; url: string }>>([]);
  const [totalPhotoCount, setTotalPhotoCount] = useState<number>(0);
  const [hydrating, setHydrating] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!groupId || !user?.id) return;
    let cancelled = false;
    // Clear previous circle state immediately so stale data never flashes on switch.
    setGroup(null);
    setMemberInfoMap(new Map());
    setConversationId(null);
    setLatestMessages([]);
    setNextEvent(null);
    setMyBalance(0);
    setWhoOwesWhom([]);
    setPhotoThumbs([]);
    setTotalPhotoCount(0);
    setLoading(true);
    setHydrating(true);
    setError(null);
    groupsApi
      .getGroupById(groupId)
      .then(async (g) => {
        if (cancelled) return;
        setGroup(g);
        setLoading(false);

        const [profilesRes, balRes, eventsRes, mediaRes, convRes] = await Promise.allSettled([
          fetchUsersBatch(g.members.map((m) => m.userId)),
          expenseApi.getGroupBalances(groupId),
          eventApi.listByGroup(groupId),
          mediaApi.listGroupMedia(groupId, { page: 0, size: 6 }),
          chatApi.createOrGetGroup(groupId).then(async (c) => ({
            conversationId: c.conversationId,
            messages: (await chatApi.getMessages(c.conversationId, 0, 3)).items,
          })),
        ]);
        if (cancelled) return;

        if (profilesRes.status === 'fulfilled') {
          const map = new Map<string, { name: string; avatar: string | null }>();
          for (const p of profilesRes.value) {
            map.set(p.userId, { name: p.fullName || 'Member', avatar: p.profileImage ?? null });
          }
          setMemberInfoMap(map);
        }
        if (balRes.status === 'fulfilled') {
          const row = balRes.value.balances.find((b) => b.userId === user.id);
          setMyBalance(row ? Number(row.netBalance) || 0 : 0);
          setWhoOwesWhom(Array.isArray(balRes.value.whoOwesWhom) ? balRes.value.whoOwesWhom : []);
        }
        if (eventsRes.status === 'fulfilled') {
          const upcoming = eventsRes.value
            .filter((e) => e.status !== 'CANCELLED')
            .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
          setNextEvent(upcoming[0] ?? null);
        }
        if (convRes.status === 'fulfilled') {
          setConversationId(convRes.value.conversationId);
          setLatestMessages(convRes.value.messages.slice(0, 3));
        }
        if (mediaRes.status === 'fulfilled') {
          setTotalPhotoCount(mediaRes.value.totalItems ?? mediaRes.value.items.length);
          if (mediaRes.value.items.length > 0) {
            const urls = await Promise.allSettled(
              mediaRes.value.items.slice(0, 6).map(async (item) => {
                const dl = await mediaApi.getDownloadUrl(item.id);
                return { id: item.id, url: dl.downloadUrl };
              }),
            );
            if (!cancelled) {
              setPhotoThumbs(
                urls
                  .filter((u): u is PromiseFulfilledResult<{ id: string; url: string }> => u.status === 'fulfilled')
                  .map((u) => u.value),
              );
            }
          }
        }
        if (!cancelled) setHydrating(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to load this circle.');
          setLoading(false);
          setHydrating(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [groupId, user?.id]);

  const myRole = useMemo(() => {
    if (!group || !user?.id) return 'MEMBER';
    return group.members.find((m) => m.userId === user.id)?.role ?? 'MEMBER';
  }, [group, user?.id]);

  const canEdit = myRole === 'OWNER' || myRole === 'ADMIN';

  async function handleLeaveCircle() {
    if (!group || leaving) return;
    if (!window.confirm(`Leave "${group.name}"?`)) return;
    setLeaving(true);
    setError(null);
    try {
      await groupsApi.leaveGroup(group.groupId);
      navigate('/circles', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to leave this circle right now.');
    } finally {
      setLeaving(false);
    }
  }

  if (loading) {
    return <div className="cu-skel" style={{ height: '120px', borderRadius: '0.9rem' }} />;
  }

  if (error && !group) {
    return <StatusNotice tone="danger" title="Circle unavailable" message={error} />;
  }

  if (!group) {
    return <StatusNotice tone="danger" title="Circle unavailable" message="Circle not found." />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      <header className="cu-circle-cover" style={{ background: coverForGroup(group.groupId), padding: '1rem 1.2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', minWidth: 0 }}>
          <GroupPhoto
            photoUrl={group.photoUrl}
            name={group.name}
            size={56}
            style={{ border: '2px solid rgba(255,255,255,0.65)', background: 'rgba(255,255,255,0.2)', color: '#FFFFFF' }}
          />
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: '1.35rem' }}>{group.name}</h1>
            <p style={{ margin: '0.2rem 0 0', opacity: 0.9, fontSize: '0.84rem' }}>
              {group.members.length} {group.members.length === 1 ? 'member' : 'members'}
              {group.description ? ` · ${group.description}` : ''}
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {canEdit && (
            <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setEditOpen(true)}>
              Edit circle
            </button>
          )}
          <button
            type="button"
            className="cu-btn cu-btn--ghost cu-btn--sm"
            style={{ color: '#FFFFFF', borderColor: 'rgba(255,255,255,0.35)' }}
            disabled={leaving}
            onClick={() => void handleLeaveCircle()}
          >
            {leaving ? 'Leaving...' : 'Leave'}
          </button>
        </div>
      </header>

      {error && (
        <StatusNotice tone="danger" title="Action failed" message={error} />
      )}

      <div className="cu-circle-tabs" role="tablist" aria-label="Circle sections">
        {(['overview', 'chat', 'photos', 'expenses', 'events', 'location'] as CircleTab[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`cu-circle-tab${tab === t ? ' cu-circle-tab--active' : ''}`}
            onClick={() => {
              if (t === 'chat') {
                navigate(`/chat?groupId=${encodeURIComponent(group.groupId)}`);
              } else {
                setTab(t);
              }
            }}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === 'overview' && user?.id && (
        <CircleOverview
          key={group.groupId}
          group={group}
          currentUserId={user.id}
          memberInfoMap={memberInfoMap}
          myBalance={myBalance}
          whoOwesWhom={whoOwesWhom}
          nextEvent={nextEvent}
          conversationId={conversationId}
          latestMessages={latestMessages}
          photoThumbs={photoThumbs}
          totalPhotoCount={totalPhotoCount}
          hydrating={hydrating}
          canEdit={canEdit}
          onOpenTab={setTab}
          onOpenEdit={() => setEditOpen(true)}
          onOpenAddMember={() => setAddMemberOpen(true)}
          onGroupUpdated={(updated) => setGroup(updated)}
          onMessageSent={(msg) => setLatestMessages((prev) => [msg, ...prev].slice(0, 3))}
        />
      )}

      {tab === 'photos' && <MediaAlbumsPage key={group.groupId} initialGroupId={group.groupId} embedded />}
      {tab === 'expenses' && <ExpensesPage key={group.groupId} groupId={group.groupId} currentUserId={user?.id} embedded />}
      {tab === 'events' && <EventsPage key={group.groupId} groupId={group.groupId} currentUserId={user?.id} embedded />}
      {tab === 'location' && <LocationPage key={group.groupId} groupId={group.groupId} embedded />}

      {canEdit && user?.id && (
        <EditCircleDialog
          open={editOpen}
          group={group}
          currentUserId={user.id}
          memberMap={memberInfoMap}
          onClose={() => setEditOpen(false)}
          onUpdated={(updated) => setGroup(updated)}
          onOpenAddMember={() => {
            setEditOpen(false);
            setAddMemberOpen(true);
          }}
        />
      )}

      {canEdit && (
        <AddMemberDialog
          open={addMemberOpen}
          group={group}
          onClose={() => setAddMemberOpen(false)}
          onInvited={() => {
            void groupsApi.getGroupById(group.groupId).then(setGroup).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
