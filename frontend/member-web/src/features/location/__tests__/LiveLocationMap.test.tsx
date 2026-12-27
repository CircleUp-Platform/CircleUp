import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as memberProfiles from '../../groups/utils/memberProfiles';
import type { LiveMemberLocationResponse } from '../types/location';
import { LiveLocationMap, isValidCoordinate } from '../components/LiveLocationMap';

const mockSetView = vi.fn();
const mockFitBounds = vi.fn();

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
  Marker: ({
    position,
    title,
    icon,
    children,
  }: {
    position: [number, number];
    title?: string;
    icon?: { options?: { html?: string } };
    children?: ReactNode;
  }) => (
    <div
      data-testid="map-marker"
      data-lat={String(position[0])}
      data-lng={String(position[1])}
      data-title={title ?? ''}
      data-icon-html={icon?.options?.html ?? ''}
    >
      {children}
    </div>
  ),
  Popup: ({ children }: { children: ReactNode }) => <div data-testid="map-popup">{children}</div>,
  useMap: () => ({
    setView: mockSetView,
    fitBounds: mockFitBounds,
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
    vi.spyOn(memberProfiles, 'useMemberProfiles').mockReturnValue({
      profiles: {
        'user-1': { userId: 'user-1', fullName: 'Alex Mercer', email: 'alex@example.com' },
        'user-2': { userId: 'user-2', fullName: 'Priya Nair', email: 'priya@example.com' },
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

  it('renders an empty state when no valid locations exist', () => {
    render(<LiveLocationMap members={[]} currentUserId="user-1" />);
    expect(screen.getByText('No locations on the map yet')).toBeInTheDocument();
    expect(screen.queryByTestId('map-container')).not.toBeInTheDocument();
  });

  it('renders a marker and popup for a valid single member and fits view once', () => {
    render(<LiveLocationMap members={[memberA]} currentUserId="user-1" />);
    const markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(1);
    expect(markers[0]).toHaveAttribute('data-lat', '12.9716');
    expect(markers[0]).toHaveAttribute('data-lng', '77.5946');
    expect(screen.getByTestId('tile-layer')).toHaveAttribute(
      'data-url',
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    );
    expect(screen.getByText('Alex Mercer (You)')).toBeInTheDocument();
    expect(screen.getByText(/Accuracy ±12 m/)).toBeInTheDocument();
    expect(mockSetView).toHaveBeenCalledTimes(1);
  });

  it('renders multiple members, distinguishes the current user, and fits bounds once', () => {
    render(<LiveLocationMap members={[memberA, memberB]} currentUserId="user-1" />);
    const markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(2);

    const currentUserMarker = markers.find((m) => m.getAttribute('data-title') === 'Alex Mercer (You)');
    const otherMarker = markers.find((m) => m.getAttribute('data-title') === 'Priya Nair');
    expect(currentUserMarker).toBeDefined();
    expect(otherMarker).toBeDefined();
    expect(currentUserMarker?.getAttribute('data-icon-html')).toContain('#5B3DF5');
    expect(otherMarker?.getAttribute('data-icon-html')).toContain('#17B890');
    expect(mockFitBounds).toHaveBeenCalledTimes(1);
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

  it('updates marker coordinates on live updates without re-fitting bounds for the same member set', () => {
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

    const markers = screen.getAllByTestId('map-marker');
    expect(markers).toHaveLength(2);
    expect(markers[0]).toHaveAttribute('data-lat', '12.99');
    expect(markers[0]).toHaveAttribute('data-lng', '77.61');
    expect(mockFitBounds).toHaveBeenCalledTimes(1);
  });
});
