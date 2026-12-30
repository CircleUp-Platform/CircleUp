import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarIcon,
  ImageIcon,
  MessageSquareIcon,
  MoreVerticalIcon,
  NavFriendsIcon,
  UsersIcon,
  WalletIcon,
} from '../../shared/components/Icons';
import { formatBalanceLabel, formatCurrency } from '../../shared/utils/currency';
import {
  formatCalendarDay,
  formatCalendarMonth,
  formatCountdown,
  formatShortTime,
} from '../../shared/utils/dates';
import { callsApi } from '../calls/api/callsApi';
import { useActiveCall } from '../calls/context/ActiveCallContext';
import { chatApi } from '../chat/api/chatApi';
import type { MessageResponse } from '../chat/types/chat';
import { eventApi } from '../events/api/eventApi';
import type { EventSummaryResponse, RsvpStatus } from '../events/types/event';
import type { DebtTransferResponse } from '../expenses/types/expense';
import { friendsApi } from '../friends/api/friendsApi';
import { groupsApi } from '../groups/api/groupsApi';
import type { GroupDetails } from '../groups/types';

export interface MemberProfileInfo {
  name: string;
  avatar: string | null;
}

export interface CircleOverviewProps {
  group: GroupDetails;
  currentUserId: string;
  memberInfoMap: Map<string, MemberProfileInfo>;
  myBalance: number;
  whoOwesWhom: DebtTransferResponse[];
  nextEvent: EventSummaryResponse | null;
  conversationId: string | null;
  latestMessages: MessageResponse[];
  photoThumbs: Array<{ id: string; url: string }>;
  totalPhotoCount: number;
  hydrating: boolean;
  canEdit: boolean;
  onOpenTab: (tab: 'overview' | 'photos' | 'expenses' | 'events' | 'location') => void;
  onOpenEdit: () => void;
  onOpenAddMember: () => void;
  onGroupUpdated: (updated: GroupDetails) => void;
  onMessageSent: (msg: MessageResponse) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0]?.[0] ?? 'M').toUpperCase();
}

function Avatar40({
  avatar,
  name,
  online,
  size = 40,
}: {
  avatar: string | null | undefined;
  name: string;
  online?: boolean;
  size?: number;
}) {
  return (
    <span className="cu-ov-avatar-wrap" style={{ width: size, height: size }}>
      {avatar ? (
        <img
          src={avatar}
          alt={name}
          className="cu-ov-avatar-img"
          style={{ width: size, height: size }}
        />
      ) : (
        <span
          className="cu-ov-avatar-fallback"
          style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.38)) }}
          aria-hidden="true"
        >
          {getInitials(name)}
        </span>
      )}
      {online && <span className="cu-ov-online-dot" aria-label="Online" />}
    </span>
  );
}

function messageKindBadge(msg: MessageResponse): string | null {
  if (msg.messageType === 'IMAGE') return '📷 Photo';
  if (msg.messageType === 'FILE') {
    if (msg.attachmentMimeType?.startsWith('audio/')) return '🎤 Voice';
    return '📎 File';
  }
  return null;
}

export function CircleOverview({
  group,
  currentUserId,
  memberInfoMap,
  myBalance,
  whoOwesWhom,
  nextEvent,
  conversationId,
  latestMessages,
  photoThumbs,
  totalPhotoCount,
  hydrating,
  canEdit,
  onOpenTab,
  onOpenEdit,
  onOpenAddMember,
  onGroupUpdated,
  onMessageSent,
}: CircleOverviewProps) {
  const navigate = useNavigate();
  const { joinWithResponse } = useActiveCall();

  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [requestedIds, setRequestedIds] = useState<Set<string>>(new Set());
  const [onlineMap, setOnlineMap] = useState<Record<string, boolean>>({});
  const [openMenuUserId, setOpenMenuUserId] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);

  const [rsvpState, setRsvpState] = useState<RsvpStatus | null>(null);
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [quickReply, setQuickReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const myRole = group.members.find((m) => m.userId === currentUserId)?.role ?? 'MEMBER';
  const isOwner = myRole === 'OWNER';

  useEffect(() => {
    let cancelled = false;
    friendsApi
      .listFriends(0, 50)
      .then((list) => {
        if (!cancelled) setFriendIds(new Set(list.map((f) => f.userId.toLowerCase())));
      })
      .catch(() => {});

    const otherIds = group.members.map((m) => m.userId).filter((id) => id !== currentUserId);
    if (otherIds.length > 0) {
      chatApi
        .getPresence(otherIds)
        .then((res) => {
          if (!cancelled && res.online) setOnlineMap(res.online);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [group.members, currentUserId]);

  async function handleOpenDirectChat(userId: string) {
    try {
      const conv = await chatApi.createOrGetDirect(userId);
      navigate(`/chat?conversationId=${encodeURIComponent(conv.conversationId)}`);
    } catch {
      navigate('/chat');
    }
  }

  async function handleAddFriend(userId: string) {
    try {
      await friendsApi.sendRequest(userId);
      setRequestedIds((prev) => new Set(prev).add(userId));
    } catch {
      setRoleError('Could not send friend request right now.');
    }
  }

  async function handleRole(userId: string, role: 'ADMIN' | 'MEMBER') {
    setOpenMenuUserId(null);
    setRoleError(null);
    try {
      await groupsApi.updateMemberRole(group.groupId, userId, role);
      const updated = await groupsApi.getGroupById(group.groupId);
      onGroupUpdated(updated);
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : 'Could not update role.');
    }
  }

  async function handleRemove(userId: string) {
    setOpenMenuUserId(null);
    setRoleError(null);
    try {
      await groupsApi.removeMember(group.groupId, userId);
      const updated = await groupsApi.getGroupById(group.groupId);
      onGroupUpdated(updated);
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : 'Could not remove member.');
    }
  }

  async function handleTransferOwner(userId: string) {
    setOpenMenuUserId(null);
    setRoleError(null);
    try {
      const updated = await groupsApi.transferOwnership(group.groupId, userId);
      onGroupUpdated(updated);
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : 'Could not transfer ownership.');
    }
  }

  async function handleRsvp(status: RsvpStatus) {
    if (!nextEvent || rsvpBusy) return;
    setRsvpBusy(true);
    try {
      await eventApi.submitRsvp(nextEvent.id, { status });
      setRsvpState(status);
    } catch {
      setRoleError('Could not save your RSVP.');
    } finally {
      setRsvpBusy(false);
    }
  }

  async function handleStartEventCall() {
    try {
      const started = await callsApi.startCall({ groupId: group.groupId, callType: 'VIDEO' });
      await joinWithResponse(started, {
        video: true,
        returnTo: `/circles/${group.groupId}`,
        title: nextEvent?.title || group.name,
      });
    } catch {
      setRoleError('Could not start call right now.');
    }
  }

  async function handleQuickReply(e: FormEvent) {
    e.preventDefault();
    const text = quickReply.trim();
    if (!text || !conversationId || sendingReply) return;
    setSendingReply(true);
    try {
      const sent = await chatApi.sendMessage(conversationId, text);
      setQuickReply('');
      onMessageSent(sent);
    } catch {
      setRoleError('Could not send message.');
    } finally {
      setSendingReply(false);
    }
  }

  const extraPhotos = Math.max(0, totalPhotoCount - 6);
  const topDebts = whoOwesWhom.slice(0, 3);

  return (
    <div className="cu-ov-layout">
      {/* LEFT COLUMN: Members (full height on desktop) */}
      <section className="cu-card cu-ov-card cu-ov-members" aria-label="Members">
        <header className="cu-ov-card-head">
          <div className="cu-ov-card-title">
            <UsersIcon size={18} />
            <span>Members ({group.members.length})</span>
          </div>
          {canEdit && (
            <button type="button" className="cu-ov-link-btn" onClick={onOpenEdit}>
              View all
            </button>
          )}
        </header>

        {roleError && (
          <div className="cu-notice cu-notice--danger" style={{ padding: '0.45rem 0.65rem', fontSize: '0.78rem' }}>
            {roleError}
          </div>
        )}

        {canEdit && (
          <button
            type="button"
            className="cu-ov-add-member-row"
            onClick={onOpenAddMember}
          >
            <span className="cu-ov-add-member-icon" aria-hidden="true">+</span>
            <span>Add member</span>
          </button>
        )}

        <div className="cu-ov-member-list">
          {group.members.map((m) => {
            const info = memberInfoMap.get(m.userId);
            const name = info?.name || 'Member';
            const isSelf = m.userId === currentUserId;
            const isFriend = friendIds.has(m.userId.toLowerCase());
            const requested = requestedIds.has(m.userId);
            const online = Boolean(onlineMap[m.userId]);
            const targetIsOwner = m.role === 'OWNER';
            const targetIsAdmin = m.role === 'ADMIN';

            return (
              <div key={m.userId} className="cu-ov-member-row">
                <button
                  type="button"
                  className="cu-ov-member-main"
                  onClick={() => navigate(isSelf ? '/profile' : '/friends')}
                >
                  <Avatar40 avatar={info?.avatar} name={name} online={!isSelf && online} />
                  <span className="cu-ov-member-meta">
                    <span className="cu-ov-member-name">
                      {name}{isSelf ? ' (You)' : ''}
                    </span>
                    <span className="cu-ov-member-badges">
                      {targetIsOwner && <span className="cu-badge cu-badge--primary cu-ov-badge">Owner</span>}
                      {targetIsAdmin && <span className="cu-badge cu-ov-badge">Admin</span>}
                      {!targetIsOwner && !targetIsAdmin && (
                        <span style={{ fontSize: '0.72rem', color: 'var(--cu-color-text-muted)' }}>Member</span>
                      )}
                    </span>
                  </span>
                </button>

                {!isSelf && (
                  <div className="cu-ov-member-actions">
                    <button
                      type="button"
                      className="cu-chat__icon-btn"
                      title={`Message ${name}`}
                      aria-label={`Message ${name}`}
                      onClick={() => void handleOpenDirectChat(m.userId)}
                    >
                      <MessageSquareIcon size={17} />
                    </button>
                    {!isFriend && (
                      requested ? (
                        <span className="cu-badge cu-ov-badge">Requested</span>
                      ) : (
                        <button
                          type="button"
                          className="cu-btn cu-btn--secondary cu-btn--sm"
                          style={{ padding: '0.2rem 0.45rem', fontSize: '0.68rem' }}
                          onClick={() => void handleAddFriend(m.userId)}
                        >
                          <NavFriendsIcon size={12} /> Add friend
                        </button>
                      )
                    )}

                    {canEdit && !targetIsOwner && (
                      <div style={{ position: 'relative' }}>
                        <button
                          type="button"
                          className="cu-chat__icon-btn"
                          aria-label={`Manage ${name}`}
                          onClick={() => setOpenMenuUserId((id) => (id === m.userId ? null : m.userId))}
                        >
                          <MoreVerticalIcon size={16} />
                        </button>
                        {openMenuUserId === m.userId && (
                          <div className="cu-ov-row-menu" role="menu">
                            {!targetIsAdmin ? (
                              <button type="button" role="menuitem" className="cu-user-menu-item" onClick={() => void handleRole(m.userId, 'ADMIN')}>
                                Make admin
                              </button>
                            ) : (
                              <button type="button" role="menuitem" className="cu-user-menu-item" onClick={() => void handleRole(m.userId, 'MEMBER')}>
                                Dismiss admin
                              </button>
                            )}
                            {isOwner && (
                              <button type="button" role="menuitem" className="cu-user-menu-item" onClick={() => void handleTransferOwner(m.userId)}>
                                Transfer ownership
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              className="cu-user-menu-item cu-user-menu-item--danger"
                              onClick={() => void handleRemove(m.userId)}
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* RIGHT COLUMN: 4 Cards */}
      <div className="cu-ov-right-grid">
        {/* 1. BALANCE */}
        <section className="cu-card cu-ov-card cu-ov-card--clickable" onClick={() => onOpenTab('expenses')}>
          <header className="cu-ov-card-head">
            <div className="cu-ov-card-title">
              <WalletIcon size={18} />
              <span>Balance</span>
            </div>
            <button type="button" className="cu-ov-link-btn" onClick={(e) => { e.stopPropagation(); onOpenTab('expenses'); }}>
              View all
            </button>
          </header>

          {hydrating ? (
            <div className="cu-skel" style={{ height: '64px' }} />
          ) : (
            <>
              <div
                className="cu-ov-balance-amount"
                style={{
                  color:
                    myBalance > 0.005
                      ? 'var(--cu-money-positive, #157A52)'
                      : myBalance < -0.005
                        ? 'var(--cu-money-negative, #C0392B)'
                        : 'var(--cu-color-text)',
                }}
              >
                {formatBalanceLabel(myBalance, {
                  settledLabel: 'All settled up',
                  owedLabel: 'Owed to you',
                  oweLabel: 'You owe',
                })}
              </div>

              {topDebts.length === 0 ? (
                <p className="cu-ov-empty">No open balances right now.</p>
              ) : (
                <div className="cu-ov-debt-list">
                  {topDebts.map((d, idx) => {
                    const fromInfo = memberInfoMap.get(d.fromUserId);
                    const toInfo = memberInfoMap.get(d.toUserId);
                    return (
                      <div key={`${d.fromUserId}-${d.toUserId}-${idx}`} className="cu-ov-debt-row">
                        <Avatar40 avatar={fromInfo?.avatar} name={fromInfo?.name || 'Member'} size={26} />
                        <span className="cu-ov-debt-text">
                          <strong>{fromInfo?.name || 'Member'}</strong> owes <strong>{toInfo?.name || 'Member'}</strong>
                        </span>
                        <span className="cu-ov-debt-amt">{formatCurrency(d.amount)}</span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="cu-ov-card-actions" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => onOpenTab('expenses')}>
                  Add expense
                </button>
                <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => onOpenTab('expenses')}>
                  Settle up
                </button>
              </div>
            </>
          )}
        </section>

        {/* 2. NEXT EVENT */}
        <section className="cu-card cu-ov-card cu-ov-card--clickable" onClick={() => onOpenTab('events')}>
          <header className="cu-ov-card-head">
            <div className="cu-ov-card-title">
              <CalendarIcon size={18} />
              <span>Next event</span>
            </div>
            <button type="button" className="cu-ov-link-btn" onClick={(e) => { e.stopPropagation(); onOpenTab('events'); }}>
              View all
            </button>
          </header>

          {hydrating ? (
            <div className="cu-skel" style={{ height: '78px' }} />
          ) : !nextEvent ? (
            <div className="cu-ov-empty-wrap">
              <p className="cu-ov-empty">No upcoming events scheduled.</p>
              <button
                type="button"
                className="cu-btn cu-btn--secondary cu-btn--sm"
                onClick={(e) => { e.stopPropagation(); onOpenTab('events'); }}
              >
                Create event
              </button>
            </div>
          ) : (
            <>
              <div className="cu-ov-event-row">
                <div className="cu-ov-cal-block" aria-hidden="true">
                  <span className="cu-ov-cal-month">{formatCalendarMonth(nextEvent.startTime)}</span>
                  <span className="cu-ov-cal-day">{formatCalendarDay(nextEvent.startTime)}</span>
                </div>
                <div className="cu-ov-event-info">
                  <strong className="cu-ov-event-title">{nextEvent.title}</strong>
                  <span className="cu-ov-event-meta">
                    {formatShortTime(nextEvent.startTime)}
                    {nextEvent.location ? ` · ${nextEvent.location}` : ''}
                  </span>
                  <span className="cu-badge cu-badge--primary cu-ov-badge" style={{ alignSelf: 'flex-start' }}>
                    {formatCountdown(nextEvent.startTime)}
                  </span>
                </div>
              </div>

              <div className="cu-ov-attendee-stack">
                {group.members.slice(0, 5).map((m) => {
                  const info = memberInfoMap.get(m.userId);
                  return <Avatar40 key={m.userId} avatar={info?.avatar} name={info?.name || 'Member'} size={26} />;
                })}
                {group.members.length > 5 && (
                  <span className="cu-ov-stack-more">+{group.members.length - 5}</span>
                )}
              </div>

              <div className="cu-ov-card-actions" onClick={(e) => e.stopPropagation()}>
                {(['GOING', 'NOT_GOING', 'MAYBE'] as RsvpStatus[]).map((status) => {
                  const label = status === 'GOING' ? 'Yes' : status === 'NOT_GOING' ? 'No' : 'Maybe';
                  const active = rsvpState === status;
                  return (
                    <button
                      key={status}
                      type="button"
                      disabled={rsvpBusy}
                      className={`cu-btn cu-btn--sm ${active ? 'cu-btn--primary' : 'cu-btn--secondary'}`}
                      onClick={() => void handleRsvp(status)}
                    >
                      {label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="cu-btn cu-btn--ghost cu-btn--sm"
                  onClick={() => void handleStartEventCall()}
                >
                  Start call
                </button>
              </div>
            </>
          )}
        </section>

        {/* 3. LATEST MESSAGES */}
        <section
          className="cu-card cu-ov-card cu-ov-card--clickable"
          onClick={() => navigate(`/chat?groupId=${encodeURIComponent(group.groupId)}`)}
        >
          <header className="cu-ov-card-head">
            <div className="cu-ov-card-title">
              <MessageSquareIcon size={18} />
              <span>Latest messages</span>
            </div>
            <button
              type="button"
              className="cu-ov-link-btn"
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/chat?groupId=${encodeURIComponent(group.groupId)}`);
              }}
            >
              View all
            </button>
          </header>

          {hydrating ? (
            <div className="cu-skel" style={{ height: '72px' }} />
          ) : latestMessages.length === 0 ? (
            <p className="cu-ov-empty">No messages yet. Say hello below.</p>
          ) : (
            <div className="cu-ov-msg-list">
              {latestMessages.map((msg) => {
                const info = memberInfoMap.get(msg.senderId);
                const senderName = msg.senderId === currentUserId ? 'You' : info?.name || 'Member';
                const kind = messageKindBadge(msg);
                return (
                  <div key={msg.messageId} className="cu-ov-msg-row">
                    <Avatar40 avatar={info?.avatar} name={senderName} size={30} />
                    <div className="cu-ov-msg-body">
                      <div className="cu-ov-msg-top">
                        <strong>{senderName}</strong>
                        <span className="cu-ov-msg-time">{formatShortTime(msg.createdAt)}</span>
                      </div>
                      <span className="cu-ov-msg-text">
                        {kind ? `${kind}${msg.content ? ` · ${msg.content}` : ''}` : msg.content}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {conversationId && (
            <form
              className="cu-ov-quick-reply"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => void handleQuickReply(e)}
            >
              <input
                type="text"
                className="cu-input"
                style={{ height: '36px', fontSize: '0.84rem' }}
                placeholder="Quick reply..."
                value={quickReply}
                disabled={sendingReply}
                onChange={(e) => setQuickReply(e.target.value)}
              />
              <button
                type="submit"
                className="cu-btn cu-btn--primary cu-btn--sm"
                disabled={sendingReply || !quickReply.trim()}
              >
                Send
              </button>
            </form>
          )}
        </section>

        {/* 4. RECENT PHOTOS */}
        <section className="cu-card cu-ov-card cu-ov-card--clickable" onClick={() => onOpenTab('photos')}>
          <header className="cu-ov-card-head">
            <div className="cu-ov-card-title">
              <ImageIcon size={18} />
              <span>Recent photos</span>
            </div>
            <button type="button" className="cu-ov-link-btn" onClick={(e) => { e.stopPropagation(); onOpenTab('photos'); }}>
              View all
            </button>
          </header>

          {hydrating ? (
            <div className="cu-ov-photo-grid">
              {[1, 2, 3].map((i) => (
                <div key={i} className="cu-skel" style={{ aspectRatio: '1', borderRadius: '8px' }} />
              ))}
            </div>
          ) : photoThumbs.length === 0 ? (
            <div className="cu-ov-empty-wrap">
              <p className="cu-ov-empty">No photos shared yet.</p>
              <button
                type="button"
                className="cu-btn cu-btn--secondary cu-btn--sm"
                onClick={(e) => { e.stopPropagation(); onOpenTab('photos'); }}
              >
                Upload photo
              </button>
            </div>
          ) : (
            <>
              <div className="cu-ov-photo-grid">
                {photoThumbs.slice(0, 6).map((p, idx) => {
                  const isLastWithMore = idx === 5 && extraPhotos > 0;
                  return (
                    <div key={p.id} className="cu-ov-photo-cell">
                      <img src={p.url} alt="" className="cu-ov-photo-img" />
                      {isLastWithMore && (
                        <div className="cu-ov-photo-more">+{extraPhotos}</div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="cu-ov-card-actions" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="cu-btn cu-btn--secondary cu-btn--sm"
                  onClick={() => onOpenTab('photos')}
                >
                  Upload photo
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
