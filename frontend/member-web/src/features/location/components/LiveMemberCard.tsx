import { getMemberInitials } from '../../groups/utils/memberProfiles';
import type { LiveMemberLocationResponse } from '../types/location';

interface LiveMemberCardProps {
  member: LiveMemberLocationResponse;
  displayName: string;
  isCurrentUser: boolean;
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
}: LiveMemberCardProps) {
  const initials = getMemberInitials(displayName) ?? '?';
  const roundedAccuracy = Math.max(0, Math.round(member.accuracyMeters));

  return (
    <article
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1rem',
        padding: '0.9rem 1.1rem',
        borderRadius: 'var(--cu-radius-md)',
        border: '1px solid var(--cu-color-border)',
        background: 'var(--cu-color-surface)',
        color: 'var(--cu-color-text)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
        <div
          aria-hidden="true"
          style={{
            width: '2.25rem',
            height: '2.25rem',
            borderRadius: 'var(--cu-radius-full)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 600,
            fontSize: '0.875rem',
            flexShrink: 0,
            background: isCurrentUser ? 'var(--cu-color-primary-soft)' : 'var(--cu-color-success-soft)',
            color: 'var(--cu-color-text)',
          }}
        >
          {initials}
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
