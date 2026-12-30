import { forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as memberProfiles from '../../groups/utils/memberProfiles';
import type { LiveMemberLocationResponse } from '../types/location';
import {
  CURRENT_USER_MARKER_COLOR,
  LiveLocationMap,
  MEMBER_MARKER_PALETTE,
  computeMarkerDisplayOffsets,
  isSafeAvatarUrl,
  isValidCoordinate,
  resolveMarkerLabel,
} from '../components/LiveLocationMap';

const mockSetView = vi.fn();
const mockFitBounds = vi.fn();
const mockGetZoom = vi.fn(() => 13);
const mockOpenPopup = vi.fn();

vi.mock('react-leaflet', () => ({
  MapContainer: ({
    center,
    zoom,
    children,
  }: {
    center: [number, number];
    zoom: number;
    children: ReactNode;
  }) => (
    <div
      data-testid="map-container"
      data-center={center.join(',')}
      data-zoom={String(zoom)}
    >
      {children}
    </div>
  ),
  TileLayer: ({ url, attribution }: { url: string; attribution: string }) => (
    <div data-testid="tile-layer" data-url={url} data-attribution={attribution} />
  ),
  Marker: forwardRef(function MockMarker(
    {
      position,
      title,
      icon,
      zIndexOffset,
      eventHandlers,
      children,
    }: {
      position: [number, number];
      title?: string;
      icon?: { options?: { html?: string; iconAnchor?: [number, number] } };
      zIndexOffset?: number;
      eventHandlers?: { click?: () => void };
      children?: ReactNode;
    },
    ref,
  ) {
    useImperativeHandle(ref, () => ({
      openPopup: () => mockOpenPopup(title),
    }));
    return (
      <div
        data-testid="map-marker"
        data-lat={String(position[0])}
        data-lng={String(position[1])}
        data-title={title ?? ''}
        data-icon-html={icon?.options?.html ?? ''}
        data-icon-anchor={(icon?.options?.iconAnchor ?? []).join(',')}
        data-z-index-offset={String(zIndexOffset ?? 0)}
        onClick={() => eventHandlers?.click?.()}
      >
        {children}
      </div>
    );
  }),
  Popup: ({ children }: { children: ReactNode }) => <div data-testid="map-popup">{children}</div>,
  useMap: () => ({
    setView: mockSetView,
    fitBounds: mockFitBounds,
    getZoom: mockGetZoom,
  }),
}));

describe('LiveLocationMap', () => {
  const memberA: LiveMemberLocationResponse = {
    groupId: 'group-1',
    userId: 'user-1',
    latitude: 12.9716,
    longitude: 77.5946,
    accuracyMeters: 12.4,
    updatedAt: '2026-12-27T10:05:00Z',
    expiresAt: '2026-12-27T11:00:00Z',
  };

  const memberB: LiveMemberLocationResponse = {
    groupId: 'group-1',
    userId: 'user-2',
    latitude: 13.0827,
    longitude: 80.2707,
    accuracyMeters: 25.1,
    updatedAt: '2026-12-27T10:06:00Z',
    expiresAt: '2026-12-27T11:00:00Z',
  };

  beforeEach(() => {
    mockSetView.mockReset();
    mockFitBounds.mockReset();
    mockGetZoom.mockReset().mockReturnValue(13);
    mockOpenPopup.mockReset();
    vi.spyOn(memberProfiles, 'useMemberProfiles').mockReturnValue({
      profiles: {
        'user-1': { userId: 'user-1', fullName: 'Alex Mercer', email: 'alex@example.com' },
        'user-2': { userId: 'user-2', fullName: 'Priya Nair', email: 'priya@example.com' },
        'user-3': {
          userId: 'user-3',
          fullName: 'Sam Rao',
          email: 'sam@example.com',
          profileImage: 'https://cdn.example.com/avatars/sam.png',
        },
        'user-4': {
          userId: 'user-4',
          fullName: 'Unsafe Img',
          email: 'unsafe@example.com',
          profileImage: 'javascript:alert(1)',
        },
      },
      loading: false,
    });
  });

  it('validates coordinate ranges accurately', () => {
    expect(isValidCoordinate(memberA)).toBe(true);
    expect(isValidCoordinate({ ...memberA, latitude: Number.NaN })).toBe(false);
    expect(isValidCoordinate({ ...memberA, longitude: Number.POSITIVE_INFINITY })).toBe(false);
    expect(isValidCoordinate({ ...memberA, latitude: 90.1 })).toBe(false);
    expect(isValidCoordinate({ ...memberA, latitude: -90.1 })).toBe(false);
    expect(isValidCoordinate({ ...memberA, longitude: 180.1 })).toBe(false);
    expect(isValidCoordinate({ ...memberA, longitude: -180.1 })).toBe(false);
  });

  it('validates safe avatar URLs', () => {
    expect(isSafeAvatarUrl('https://cdn.example.com/a.png')).toBe(true);
    expect(isSafeAvatarUrl('/api/media/avatars/a.png')).toBe(true);
    expect(isSafeAvatarUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAvatarUrl('//evil.example/a.png')).toBe(false);
    expect(isSafeAvatarUrl('')).toBe(false);
    expect(isSafeAvatarUrl(null)).toBe(false);
  });

  it('resolves privacy-safe marker labels with username fallback and never exposes email', () => {
    expect(
      resolveMarkerLabel('user-1', { fullName: 'Alex Mercer' }, true),
    ).toBe('Alex Mercer (You)');
    expect(
      resolveMarkerLabel('user-2', { fullName: '', username: 'priya_n' }, false),
    ).toBe('priya_n');
    expect(
      resolveMarkerLabel('d7298c36-1300-477b-a264-8150dcaa7c28', { fullName: 'secret@example.com' }, false),
    ).toBe('Member d7298c36');
    expect(
      resolveMarkerLabel('d7298c36-1300-477b-a264-8150dcaa7c28', null, false),
    ).toBe('Member d7298c36');
  });

  it('always displays the member label above markers both with and without profile pictures', () => {
    const memberC: LiveMemberLocationResponse = { ...memberB, userId: 'user-3', latitude: 13.09 };
    render(
      <LiveLocationMap
        members={[memberA, memberC]}
        currentUserId="user-1"
      />,
    );
    const markers = screen.getAllByTestId('map-marker');
    const alexHtml = markers.find((m) => m.getAttribute('data-title') === 'Alex Mercer (You)')?.getAttribute('data-icon-html') ?? '';
    const samHtml = markers.find((m) => m.getAttribute('data-title') === 'Sam Rao')?.getAttribute('data-icon-html') ?? '';

    expect(alexHtml).toContain('data-marker-label="true"');
    expect(alexHtml).toContain('Alex Mercer (You)');
    expect(alexHtml).toContain('AM');
    expect(alexHtml).not.toContain('alex@example.com');

    expect(samHtml).toContain('data-marker-label="true"');
    expect(samHtml).toContain('Sam Rao');
    expect(samHtml).toContain('<img src="https://cdn.example.com/avatars/sam.png"');
    expect(samHtml).not.toContain('sam@example.com');
  });

  it('renders an empty state when no valid locations exist', () => {
    render(<LiveLocationMap members={[]} currentUserId="user-1" />);
    expect(screen.getByText('No locations on the map yet')).toBeInTheDocument();
    expect(screen.queryByTestId('map-container')).not.toBeInTheDocument();
  });

  it('renders a marker with initials and popup for a valid single member and fits view once', () => {
    render(<LiveLocationMap members={[memberA]} currentUserId="user-1" />);
    const markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(1);
    expect(markers[0]).toHaveAttribute('data-lat', '12.9716');
    expect(markers[0]).toHaveAttribute('data-lng', '77.5946');
    expect(markers[0].getAttribute('data-icon-html')).toContain('AM');
    expect(markers[0].getAttribute('data-icon-html')).toContain(CURRENT_USER_MARKER_COLOR);
    expect(screen.getByTestId('tile-layer')).toHaveAttribute(
      'data-url',
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    );
    expect(screen.getByText('Alex Mercer (You)')).toBeInTheDocument();
    expect(screen.getByText(/Accuracy ±12 m/)).toBeInTheDocument();
    expect(mockSetView).toHaveBeenCalledTimes(1);
  });

  it('renders multiple members with initials, avatar image when safe, and distinct current-user style', () => {
    const memberC: LiveMemberLocationResponse = { ...memberB, userId: 'user-3', latitude: 13.09 };
    const memberD: LiveMemberLocationResponse = { ...memberB, userId: 'user-4', latitude: 13.10 };
    render(
      <LiveLocationMap
        members={[memberA, memberB, memberC, memberD]}
        currentUserId="user-1"
      />,
    );
    const markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(4);

    const currentUserMarker = markers.find((m) => m.getAttribute('data-title') === 'Alex Mercer (You)');
    const samMarker = markers.find((m) => m.getAttribute('data-title') === 'Sam Rao');
    const unsafeMarker = markers.find((m) => m.getAttribute('data-title') === 'Unsafe Img');

    expect(currentUserMarker?.getAttribute('data-icon-html')).toContain(CURRENT_USER_MARKER_COLOR);
    expect(currentUserMarker?.getAttribute('data-icon-html')).toContain('AM');
    expect(samMarker?.getAttribute('data-icon-html')).toContain('<img src="https://cdn.example.com/avatars/sam.png"');
    expect(unsafeMarker?.getAttribute('data-icon-html')).not.toContain('javascript:');
    expect(unsafeMarker?.getAttribute('data-icon-html')).toContain('UI');
    expect(mockFitBounds).toHaveBeenCalledTimes(1);
  });

  it('supports eight simultaneously active members with separate markers', () => {
    expect(MEMBER_MARKER_PALETTE).toHaveLength(8);
    const eightMembers: LiveMemberLocationResponse[] = Array.from({ length: 8 }, (_, idx) => ({
      ...memberA,
      userId: `member-${idx + 1}`,
      latitude: 12.97 + idx * 0.01,
      longitude: 77.59 + idx * 0.01,
    }));

    render(<LiveLocationMap members={eightMembers} currentUserId="member-1" />);
    const markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(8);
  });

  it('applies distinct visual pixel offsets for overlapping coordinates without altering GPS positions', () => {
    const overlapping = [
      { ...memberA, userId: 'user-1', latitude: 12.9716, longitude: 77.5946 },
      { ...memberA, userId: 'user-2', latitude: 12.9716, longitude: 77.5946 },
      { ...memberA, userId: 'user-3', latitude: 12.9716, longitude: 77.5946 },
    ];
    const offsets = computeMarkerDisplayOffsets(overlapping);
    const offsetKeys = new Set(Object.values(offsets).map((o) => `${o.dx},${o.dy}`));
    expect(offsetKeys.size).toBe(3);

    render(<LiveLocationMap members={overlapping} currentUserId="user-1" />);
    const markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(3);
    markers.forEach((m) => {
      expect(m).toHaveAttribute('data-lat', '12.9716');
      expect(m).toHaveAttribute('data-lng', '77.5946');
    });
    const anchors = new Set(markers.map((m) => m.getAttribute('data-icon-anchor')));
    expect(anchors.size).toBe(3);
  });

  it('notifies parent on marker click and pans/opens popup when selectedUserId changes', () => {
    const onSelectMember = vi.fn();
    const { rerender } = render(
      <LiveLocationMap
        members={[memberA, memberB]}
        currentUserId="user-1"
        onSelectMember={onSelectMember}
      />,
    );

    const priyaMarker = screen.getAllByTestId('map-marker')
      .find((m) => m.getAttribute('data-title') === 'Priya Nair')!;
    fireEvent.click(priyaMarker);
    expect(onSelectMember).toHaveBeenCalledWith('user-2');

    rerender(
      <LiveLocationMap
        members={[memberA, memberB]}
        currentUserId="user-1"
        selectedUserId="user-2"
        focusRequestId={1}
        onSelectMember={onSelectMember}
      />,
    );

    expect(mockSetView).toHaveBeenCalledWith([13.0827, 80.2707], 15, { animate: true });
    expect(mockOpenPopup).toHaveBeenCalledWith('Priya Nair');
  });

  it('filters out invalid coordinates safely while keeping valid members', () => {
    const invalidMembers: LiveMemberLocationResponse[] = [
      { ...memberA, userId: 'bad-1', latitude: Number.NaN },
      { ...memberA, userId: 'bad-2', longitude: Number.POSITIVE_INFINITY },
      { ...memberA, userId: 'bad-3', latitude: 95 },
      { ...memberA, userId: 'bad-4', longitude: -185 },
    ];
    render(<LiveLocationMap members={[...invalidMembers, memberB]} currentUserId="user-1" />);
    const markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(1);
    expect(markers[0]).toHaveAttribute('data-title', 'Priya Nair');
  });

  it('shows empty state when all provided coordinates are invalid', () => {
    render(
      <LiveLocationMap
        members={[{ ...memberA, latitude: 120, longitude: 200 }]}
        currentUserId="user-1"
      />,
    );
    expect(screen.getByText('No locations on the map yet')).toBeInTheDocument();
  });

  it('updates marker coordinates on live updates and removes stopped/expired members', () => {
    const { rerender } = render(
      <LiveLocationMap members={[memberA, memberB]} currentUserId="user-1" />,
    );
    expect(mockFitBounds).toHaveBeenCalledTimes(1);

    const movedMemberA: LiveMemberLocationResponse = {
      ...memberA,
      latitude: 12.99,
      longitude: 77.61,
      updatedAt: '2026-12-27T10:07:00Z',
    };
    rerender(<LiveLocationMap members={[movedMemberA, memberB]} currentUserId="user-1" />);

    let markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(2);
    expect(markers[0]).toHaveAttribute('data-lat', '12.99');
    expect(markers[0]).toHaveAttribute('data-lng', '77.61');
    expect(mockFitBounds).toHaveBeenCalledTimes(1);

    // Member B stops sharing
    rerender(<LiveLocationMap members={[movedMemberA]} currentUserId="user-1" />);
    markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(1);
    expect(markers[0]).toHaveAttribute('data-title', 'Alex Mercer (You)');
  });
});
