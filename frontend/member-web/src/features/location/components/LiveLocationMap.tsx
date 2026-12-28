import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import {
  formatMemberDisplayName,
  useMemberProfiles,
} from '../../groups/utils/memberProfiles';
import { EmptyState } from '../../../shared/components/EmptyState';
import { MapPinIcon } from '../../../shared/components/Icons';
import type { LiveMemberLocationResponse } from '../types/location';

interface LiveLocationMapProps {
  members: LiveMemberLocationResponse[];
  currentUserId: string | null;
}

const DEFAULT_CENTER: [number, number] = [20.5937, 78.9629];
const DEFAULT_ZOOM = 13;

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

function formatTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return 'Unknown time';
  }
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function createMemberMarkerIcon(isCurrentUser: boolean): L.DivIcon {
  const fill = isCurrentUser ? '#5B3DF5' : '#17B890';
  const ring = isCurrentUser ? 'rgba(91, 61, 245, 0.28)' : 'rgba(23, 184, 144, 0.28)';
  const size = isCurrentUser ? 20 : 16;

  return L.divIcon({
    className: 'cu-location-marker',
    html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:9999px;background:${fill};border:3px solid #FFFFFF;box-shadow:0 0 0 5px ${ring},0 2px 6px rgba(0,0,0,0.28);"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2 + 4)],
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

export function LiveLocationMap({ members, currentUserId }: LiveLocationMapProps) {
  const validMembers = useMemo(() => members.filter(isValidCoordinate), [members]);
  const userIds = useMemo(() => validMembers.map((m) => m.userId), [validMembers]);
  const { profiles } = useMemberProfiles(userIds);

  const currentUserIcon = useMemo(() => createMemberMarkerIcon(true), []);
  const otherMemberIcon = useMemo(() => createMemberMarkerIcon(false), []);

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
          {validMembers.map((member) => {
            const isCurrentUser = currentUserId !== null && member.userId === currentUserId;
            const displayName = formatMemberDisplayName(member.userId, profiles);
            const roundedAccuracy = Math.max(0, Math.round(member.accuracyMeters));
            return (
              <Marker
                key={member.userId}
                position={[member.latitude, member.longitude]}
                icon={isCurrentUser ? currentUserIcon : otherMemberIcon}
                title={isCurrentUser ? `${displayName} (You)` : displayName}
              >
                <Popup>
                  <div style={{ minWidth: '10rem' }}>
                    <strong>
                      {displayName}
                      {isCurrentUser ? ' (You)' : ''}
                    </strong>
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
