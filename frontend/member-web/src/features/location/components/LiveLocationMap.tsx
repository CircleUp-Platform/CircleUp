import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import {
  formatMemberDisplayName,
  formatMemberFallback,
  getMemberInitials,
  useMemberProfiles,
} from '../../groups/utils/memberProfiles';
import { EmptyState } from '../../../shared/components/EmptyState';
import { MapPinIcon } from '../../../shared/components/Icons';
import type { LiveMemberLocationResponse } from '../types/location';

export const CURRENT_USER_MARKER_COLOR = '#5B3DF5';

/** Eight visually distinct, high-contrast colors for up to 8 sharing group members. */
export const MEMBER_MARKER_PALETTE = [
  '#0F766E', // deep teal
  '#D97706', // amber
  '#DC2626', // crimson
  '#2563EB', // royal blue
  '#059669', // emerald
  '#BE185D', // magenta
  '#4F46E5', // indigo
  '#B45309', // burnt orange
] as const;

const OVERLAP_EPSILON_DEG = 0.0001; // ~11 meters

export interface MarkerDisplayOffset {
  dx: number;
  dy: number;
}

interface LiveLocationMapProps {
  members: LiveMemberLocationResponse[];
  currentUserId: string | null;
  selectedUserId?: string | null;
  focusRequestId?: number;
  onSelectMember?: (userId: string) => void;
}

const DEFAULT_CENTER: [number, number] = [20.5937, 78.9629];
const DEFAULT_ZOOM = 13;
const FOCUS_MIN_ZOOM = 15;

export function isValidCoordinate(member: LiveMemberLocationResponse): boolean {
  return (
    Number.isFinite(member.latitude) &&
    Number.isFinite(member.longitude) &&
    member.latitude >= -90 &&
    member.latitude <= 90 &&
    member.longitude >= -180 &&
    member.longitude <= 180
  );
}

/** Deterministic palette color for a member so card and marker always match. */
export function getMemberMarkerColor(userId: string, isCurrentUser: boolean): string {
  if (isCurrentUser) {
    return CURRENT_USER_MARKER_COLOR;
  }
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return MEMBER_MARKER_PALETTE[hash % MEMBER_MARKER_PALETTE.length];
}

/** Allow only http(s) or same-origin relative avatar URLs. */
export function isSafeAvatarUrl(url?: string | null): url is string {
  if (!url) {
    return false;
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Resolves a compact, privacy-safe marker label.
 * Priority: fullName -> username -> short member ID fallback.
 * Never returns an email address.
 */
export function resolveMarkerLabel(
  userId: string,
  profile: { fullName?: string | null; username?: string | null } | null | undefined,
  isCurrentUser: boolean,
): string {
  const fullName = profile?.fullName?.trim() ?? '';
  const username = profile?.username?.trim() ?? '';
  let base: string;

  if (fullName && !fullName.includes('@')) {
    base = fullName;
  } else if (username && !username.includes('@')) {
    base = username;
  } else {
    base = formatMemberFallback(userId);
  }

  return isCurrentUser ? `${base} (You)` : base;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Computes visual pixel offsets (CSS iconAnchor shifts) for overlapping markers
 * WITHOUT modifying real GPS coordinates stored in member objects or popups.
 */
export function computeMarkerDisplayOffsets(
  members: LiveMemberLocationResponse[],
): Record<string, MarkerDisplayOffset> {
  const offsets: Record<string, MarkerDisplayOffset> = {};
  const buckets: LiveMemberLocationResponse[][] = [];

  for (const member of members) {
    const existing = buckets.find((bucket) => {
      const anchor = bucket[0];
      return (
        Math.abs(anchor.latitude - member.latitude) <= OVERLAP_EPSILON_DEG &&
        Math.abs(anchor.longitude - member.longitude) <= OVERLAP_EPSILON_DEG
      );
    });
    if (existing) {
      existing.push(member);
    } else {
      buckets.push([member]);
    }
  }

  for (const bucket of buckets) {
    if (bucket.length === 1) {
      offsets[bucket[0].userId] = { dx: 0, dy: 0 };
      continue;
    }
    const sorted = [...bucket].sort((a, b) => a.userId.localeCompare(b.userId));
    const radiusPx = sorted.length <= 4 ? 28 : 38;
    sorted.forEach((member, idx) => {
      const angle = (2 * Math.PI * idx) / sorted.length - Math.PI / 2;
      offsets[member.userId] = {
        dx: Math.round(Math.cos(angle) * radiusPx),
        dy: Math.round(Math.sin(angle) * radiusPx),
      };
    });
  }

  return offsets;
}

function formatTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return 'Unknown time';
  }
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function createMemberMarkerIcon(options: {
  label: string;
  initials: string;
  color: string;
  isCurrentUser: boolean;
  isSelected: boolean;
  avatarUrl?: string | null;
  offset: MarkerDisplayOffset;
}): L.DivIcon {
  const { label, initials, color, isCurrentUser, isSelected, avatarUrl, offset } = options;
  const size = isSelected ? 38 : isCurrentUser ? 36 : 32;
  const labelHeight = 20;
  const labelGap = 4;
  const totalWidth = 140;
  const totalHeight = labelHeight + labelGap + size;
  const borderColor = '#FFFFFF';
  const ring = isSelected
    ? `0 0 0 4px ${color}, 0 0 0 7px rgba(91, 61, 245, 0.35), 0 4px 12px rgba(0,0,0,0.38)`
    : isCurrentUser
      ? `0 0 0 4px rgba(91, 61, 245, 0.32), 0 3px 8px rgba(0,0,0,0.3)`
      : '0 2px 6px rgba(0,0,0,0.28)';

  const safeLabel = escapeHtml(label);
  const safeInitials = escapeHtml(initials);
  const labelBg = isSelected ? color : '#FFFFFF';
  const labelTextColor = isSelected ? '#FFFFFF' : '#111827';
  const labelBorder = isSelected ? `1px solid ${color}` : `1px solid ${color}`;
  const avatarHtml = isSafeAvatarUrl(avatarUrl)
    ? `<img src="${escapeHtml(avatarUrl)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:9999px;" onerror="this.remove();" />`
    : '';

  return L.divIcon({
    className: 'cu-location-marker',
    html: `<div style="display:flex;flex-direction:column;align-items:center;gap:${labelGap}px;width:${totalWidth}px;pointer-events:none;"><span data-marker-label="true" style="display:inline-block;max-width:${totalWidth - 8}px;padding:1px 7px;height:${labelHeight}px;line-height:${labelHeight - 2}px;border-radius:9999px;background:${labelBg};color:${labelTextColor};border:${labelBorder};font-size:11px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 1px 4px rgba(0,0,0,0.22);pointer-events:auto;">${safeLabel}</span><span data-user-initials="${safeInitials}" style="position:relative;display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:9999px;background:${color};color:#FFFFFF;font-weight:700;font-size:${Math.round(size * 0.36)}px;letter-spacing:0.02em;border:3px solid ${borderColor};box-shadow:${ring};overflow:hidden;pointer-events:auto;"><span>${safeInitials}</span>${avatarHtml}</span></div>`,
    iconSize: [totalWidth, totalHeight],
    iconAnchor: [totalWidth / 2 - offset.dx, labelHeight + labelGap + size / 2 - offset.dy],
    popupAnchor: [offset.dx, offset.dy - (labelHeight + labelGap + size / 2 + 4)],
  });
}

interface FitBoundsProps {
  members: LiveMemberLocationResponse[];
}

function FitBoundsToMembers({ members }: FitBoundsProps) {
  const map = useMap();
  const lastBoundsKeyRef = useRef<string>('');

  const boundsKey = members
    .map((m) => m.userId)
    .sort()
    .join('|');

  useEffect(() => {
    if (members.length === 0 || boundsKey === lastBoundsKeyRef.current) {
      return;
    }
    lastBoundsKeyRef.current = boundsKey;

    if (members.length === 1) {
      map.setView([members[0].latitude, members[0].longitude], DEFAULT_ZOOM, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(
      members.map((m) => [m.latitude, m.longitude] as [number, number]),
    );
    map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15, animate: true });
  }, [boundsKey, map, members]);

  return null;
}

interface SelectionControllerProps {
  members: LiveMemberLocationResponse[];
  selectedUserId?: string | null;
  focusRequestId?: number;
  markerRefs: React.MutableRefObject<Map<string, L.Marker>>;
}

function MapSelectionController({
  members,
  selectedUserId,
  focusRequestId,
  markerRefs,
}: SelectionControllerProps) {
  const map = useMap();

  useEffect(() => {
    if (!selectedUserId) {
      return;
    }
    const target = members.find((m) => m.userId === selectedUserId);
    if (!target) {
      return;
    }
    const currentZoom = typeof map.getZoom === 'function' ? map.getZoom() : DEFAULT_ZOOM;
    map.setView(
      [target.latitude, target.longitude],
      Math.max(currentZoom, FOCUS_MIN_ZOOM),
      { animate: true },
    );
    const marker = markerRefs.current.get(selectedUserId);
    if (marker && typeof marker.openPopup === 'function') {
      marker.openPopup();
    }
  }, [focusRequestId, map, markerRefs, members, selectedUserId]);

  return null;
}

export function LiveLocationMap({
  members,
  currentUserId,
  selectedUserId = null,
  focusRequestId = 0,
  onSelectMember,
}: LiveLocationMapProps) {
  const markerRefs = useRef<Map<string, L.Marker>>(new Map());
  const validMembers = useMemo(() => members.filter(isValidCoordinate), [members]);
  const userIds = useMemo(() => validMembers.map((m) => m.userId), [validMembers]);
  const { profiles } = useMemberProfiles(userIds);
  const displayOffsets = useMemo(
    () => computeMarkerDisplayOffsets(validMembers),
    [validMembers],
  );

  if (validMembers.length === 0) {
    return (
      <section
        aria-label="Live location map"
        style={{
          borderRadius: 'var(--cu-radius-md)',
          border: '1px solid var(--cu-color-border)',
          background: 'var(--cu-color-surface)',
          padding: '1.5rem 1rem',
        }}
      >
        <EmptyState
          icon={<MapPinIcon />}
          title="No locations on the map yet"
          description="Start sharing and allow browser location access to see live member markers here."
        />
      </section>
    );
  }

  const initialCenter: [number, number] =
    validMembers.length > 0
      ? [validMembers[0].latitude, validMembers[0].longitude]
      : DEFAULT_CENTER;

  return (
    <section
      aria-label="Live location map"
      style={{
        borderRadius: 'var(--cu-radius-md)',
        border: '1px solid var(--cu-color-border)',
        background: 'var(--cu-color-surface)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          height: 'clamp(18rem, 48vh, 28rem)',
          width: '100%',
        }}
      >
        <MapContainer
          center={initialCenter}
          zoom={DEFAULT_ZOOM}
          scrollWheelZoom
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url={import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'}
          />
          <FitBoundsToMembers members={validMembers} />
          <MapSelectionController
            members={validMembers}
            selectedUserId={selectedUserId}
            focusRequestId={focusRequestId}
            markerRefs={markerRefs}
          />
          {validMembers.map((member) => {
            const isCurrentUser = currentUserId !== null && member.userId === currentUserId;
            const isSelected = selectedUserId !== null && member.userId === selectedUserId;
            const profile = profiles[member.userId];
            const displayName = formatMemberDisplayName(member.userId, profiles);
            const markerLabel = resolveMarkerLabel(member.userId, profile, isCurrentUser);
            const initials = getMemberInitials(displayName, profile?.email) ?? '?';
            const color = getMemberMarkerColor(member.userId, isCurrentUser);
            const avatarUrl = profile?.profileImage ?? null;
            const offset = displayOffsets[member.userId] ?? { dx: 0, dy: 0 };
            const icon = createMemberMarkerIcon({
              label: markerLabel,
              initials,
              color,
              isCurrentUser,
              isSelected,
              avatarUrl,
              offset,
            });
            const roundedAccuracy = Math.max(0, Math.round(member.accuracyMeters));
            const title = isCurrentUser ? `${displayName} (You)` : displayName;

            return (
              <Marker
                key={member.userId}
                position={[member.latitude, member.longitude]}
                icon={icon}
                title={title}
                zIndexOffset={isSelected ? 1000 : isCurrentUser ? 500 : 100}
                eventHandlers={{
                  click: () => onSelectMember?.(member.userId),
                }}
                ref={(markerInstance) => {
                  if (markerInstance) {
                    markerRefs.current.set(member.userId, markerInstance);
                  } else {
                    markerRefs.current.delete(member.userId);
                  }
                }}
              >
                <Popup>
                  <div style={{ minWidth: '10rem' }}>
                    <strong>{title}</strong>
                    <div style={{ fontSize: '0.8125rem', marginTop: '0.25rem' }}>
                      Updated {formatTime(member.updatedAt)}
                    </div>
                    <div style={{ fontSize: '0.75rem', opacity: 0.8 }}>
                      Accuracy ±{roundedAccuracy} m · Until {formatTime(member.expiresAt)}
                    </div>
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>
    </section>
  );
}
