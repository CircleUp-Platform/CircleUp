import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAuthProvider } from '../../../app/providers/AdminAuthProvider';
import { AdminRoutes } from '../../../app/routes';
import * as portalRedirect from '../../auth/utils/portalRedirect';
import { adminMediaApi } from '../api/adminMediaApi';
import { AdminMediaPage } from '../pages/AdminMediaPage';
import type { AdminMediaItemResponse, AdminMediaPageResponse } from '../types/mediaTypes';

vi.mock('../api/adminMediaApi', () => ({
  adminMediaApi: {
    listMedia: vi.fn(),
    getMedia: vi.fn(),
    getSummary: vi.fn(),
  },
}));

const MEDIA_ONE: AdminMediaItemResponse = {
  id: 'med-1111',
  albumId: 'alb-1111',
  groupId: 'grp-1111',
  uploadedBy: 'usr-1111',
  mediaType: 'IMAGE',
  originalFilename: 'ooty-sunset.png',
  contentType: 'image/png',
  fileSizeBytes: 2048,
  uploadStatus: 'READY',
  caption: 'Sunset view',
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-20T10:05:00Z',
};

const PAGE_ZERO: AdminMediaPageResponse = {
  items: [MEDIA_ONE],
  page: 0,
  size: 20,
  totalElements: 21,
  totalPages: 2,
  hasNext: true,
  hasPrevious: false,
};

const PAGE_ONE: AdminMediaPageResponse = {
  items: [
    {
      ...MEDIA_ONE,
      id: 'med-2222',
      originalFilename: 'trip-clip.mp4',
      mediaType: 'VIDEO',
      uploadStatus: 'PENDING',
    },
  ],
  page: 1,
  size: 20,
  totalElements: 21,
  totalPages: 2,
  hasNext: false,
  hasPrevious: true,
};

function axiosStatus(status: number, message = 'Request failed'): AxiosError {
  return new AxiosError(message, 'ERR', undefined, undefined, {
    status,
    statusText: 'Error',
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
    data: { message, code: `HTTP_${status}` },
  });
}

describe('AdminMediaPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminMediaApi.getSummary).mockResolvedValue({
      totalItems: 10,
      readyItems: 7,
      pendingItems: 2,
      failedItems: 1,
      imageCount: 8,
      videoCount: 2,
      totalStorageBytes: 5120,
    });
  });

  it('loads summary, paginated list, and details without exposing forbidden storage fields', async () => {
    vi.mocked(adminMediaApi.listMedia)
      .mockResolvedValueOnce(PAGE_ZERO)
      .mockResolvedValueOnce(PAGE_ONE);
    vi.mocked(adminMediaApi.getMedia).mockResolvedValueOnce(MEDIA_ONE);

    render(<AdminMediaPage />);

    expect(await screen.findByText('ooty-sunset.png')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('7 / 2 / 1')).toBeInTheDocument();
    expect(screen.getByText('5.0 KB')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(await screen.findByText('Sunset view')).toBeInTheDocument();
    expect(screen.queryByText(/storageBucket/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/storageKey/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('trip-clip.mp4')).toBeInTheDocument();
  });

  it('supports search, filters, date ranges, and sorting', async () => {
    vi.mocked(adminMediaApi.listMedia).mockResolvedValue({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });

    render(<AdminMediaPage />);
    expect(await screen.findByText('ooty-sunset.png')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filename / caption'), { target: { value: 'sunset' } });
    fireEvent.change(screen.getByLabelText('Group ID'), { target: { value: 'grp-1111' } });
    fireEvent.change(screen.getByLabelText('Uploaded by'), { target: { value: 'usr-1111' } });
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(adminMediaApi.listMedia).toHaveBeenLastCalledWith(
        expect.objectContaining({
          search: 'sunset',
          groupId: 'grp-1111',
          uploadedBy: 'usr-1111',
          from: '2026-12-01T00:00:00Z',
          to: '2026-12-31T23:59:59.999Z',
          page: 0,
        }),
      );
    });

    fireEvent.change(screen.getByLabelText('Media type'), { target: { value: 'VIDEO' } });
    fireEvent.change(screen.getByLabelText('Upload status'), { target: { value: 'FAILED' } });
    fireEvent.change(screen.getByLabelText('Created order'), { target: { value: 'asc' } });

    await waitFor(() => {
      expect(adminMediaApi.listMedia).toHaveBeenLastCalledWith(
        expect.objectContaining({ mediaType: 'VIDEO', uploadStatus: 'FAILED', sort: 'asc' }),
      );
    });
  });

  it('handles empty, 400, 401, 403, and 404 states cleanly', async () => {
    vi.mocked(adminMediaApi.listMedia).mockResolvedValueOnce({
      items: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
      hasNext: false,
      hasPrevious: false,
    });
    const u1 = render(<AdminMediaPage />);
    expect(await screen.findByText('No media items match the current filters.')).toBeInTheDocument();
    u1.unmount();

    vi.mocked(adminMediaApi.listMedia).mockRejectedValueOnce(axiosStatus(400, 'Invalid filter'));
    const u2 = render(<AdminMediaPage />);
    expect(await screen.findByText('Invalid filter')).toBeInTheDocument();
    u2.unmount();

    vi.mocked(adminMediaApi.listMedia).mockRejectedValueOnce(axiosStatus(401));
    const u3 = render(<AdminMediaPage />);
    expect(await screen.findByText(/Your administrator session has expired/i)).toBeInTheDocument();
    u3.unmount();

    vi.mocked(adminMediaApi.listMedia).mockRejectedValueOnce(axiosStatus(403));
    const u4 = render(<AdminMediaPage />);
    expect(
      await screen.findByText(/Administrator privileges are required to view platform media/i),
    ).toBeInTheDocument();
    u4.unmount();

    vi.mocked(adminMediaApi.listMedia).mockResolvedValueOnce({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminMediaApi.getMedia).mockRejectedValueOnce(axiosStatus(404));
    render(<AdminMediaPage />);
    expect(await screen.findByText('ooty-sunset.png')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(await screen.findByText('The requested media item was not found.')).toBeInTheDocument();
  });

  it('protects /media route for unauthenticated users', async () => {
    const redirectSpy = vi
      .spyOn(portalRedirect, 'redirectToMainLogin')
      .mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={['/media']}>
        <AdminAuthProvider>
          <AdminRoutes />
        </AdminAuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(redirectSpy).toHaveBeenCalledWith(portalRedirect.buildCentralLoginUrl('/media'));
    });
    redirectSpy.mockRestore();
  });
});
