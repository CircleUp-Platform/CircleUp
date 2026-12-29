import { getMemberInitials } from '../../groups/utils/memberProfiles';
import type { LiveMemberLocationResponse } from '../types/location';
import { isSafeAvatarUrl } from './LiveLocationMap';

interface LiveMemberCardProps {
  member: LiveMemberLocationResponse;
  displayName: string;
  isCurrentUser: boolean;
  isSelected?: boolean;
  accentColor?: string;
  avatarUrl?: string | null;
  onSelect?: () => void;
}

function formatTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return 'Unknown time';
  }
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function LiveMemberCard({
  member,
  displayName,
  isCurrentUser,
  isSelected = false,
  accentColor,
  avatarUrl = null,
  onSelect,
}: LiveMemberCardProps) {
  const initials = getMemberInitials(displayName) ?? '?';
  const roundedAccuracy = Math.max(0, Math.round(member.accuracyMeters));
  const badgeColor = accentColor ?? (isCurrentUser ? '#5B3DF5' : '#0F766E');
  const showAvatar = isSafeAvatarUrl(avatarUrl);

  return (
    <article
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      aria-pressed={onSelect ? isSelected : undefined}
      data-selected={isSelected ? 'true' : 'false'}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (!onSelect) {
          return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect();
        }
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1rem',
        padding: '0.9rem 1.1rem',
        borderRadius: 'var(--cu-radius-md)',
        border: isSelected ? `2px solid ${badgeColor}` : '1px solid var(--cu-color-border)',
        background: isSelected ? 'var(--cu-color-primary-soft)' : 'var(--cu-color-surface)',
        boxShadow: isSelected ? `0 0 0 3px rgba(91, 61, 245, 0.16)` : 'none',
        color: 'var(--cu-color-text)',
        cursor: onSelect ? 'pointer' : 'default',
        transition: 'border-color 120ms ease, background 120ms ease, box-shadow 120ms ease',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
        <div
          aria-hidden="true"
          style={{
            position: 'relative',
            width: '2.25rem',
            height: '2.25rem',
            borderRadius: 'var(--cu-radius-full)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            fontSize: '0.875rem',
            flexShrink: 0,
            background: badgeColor,
            color: '#FFFFFF',
            overflow: 'hidden',
          }}
        >
          <span>{initials}</span>
          {showAvatar && (
            <img
              src={avatarUrl}
              alt=""
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
              onError={(event) => {
                event.currentTarget.style.display = 'none';
              }}
            />
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.95rem', color: 'var(--cu-color-text)' }}>
              {displayName}
            </strong>
            {isCurrentUser && (
              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  padding: '0.1rem 0.5rem',
                  borderRadius: 'var(--cu-radius-full)',
                  background: 'var(--cu-color-primary-soft)',
                  color: 'var(--cu-color-text)',
                }}
              >
                You
              </span>
            )}
          </div>
          <p
            style={{
              margin: '0.15rem 0 0',
              fontSize: '0.8125rem',
              color: 'var(--cu-color-text-muted)',
            }}
          >
            Last updated {formatTime(member.updatedAt)} · Accuracy ±{roundedAccuracy} m
          </p>
        </div>
      </div>

      <span
        style={{
          fontSize: '0.75rem',
          fontWeight: 500,
          color: 'var(--cu-color-text-muted)',
          whiteSpace: 'nowrap',
        }}
      >
        Until {formatTime(member.expiresAt)}
      </span>
    </article>
  );
}
