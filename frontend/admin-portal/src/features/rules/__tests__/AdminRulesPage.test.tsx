import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRulesPage } from '../pages/AdminRulesPage';
import { adminRulesApi } from '../api/adminRulesApi';
import type { PlatformRule } from '../types/ruleTypes';

vi.mock('../api/adminRulesApi', () => ({
  adminRulesApi: {
    listRules: vi.fn(),
    createRule: vi.fn(),
    updateRule: vi.fn(),
    updateStatus: vi.fn(),
    getHistory: vi.fn(),
  },
}));

const sampleRule: PlatformRule = {
  id: '10000000-0000-4000-8000-000000000002',
  ruleKey: 'group.size.max',
  name: 'Maximum group size',
  description: 'Upper cap on group members.',
  category: 'GROUP',
  valueType: 'INTEGER',
  value: '100',
  enabled: true,
  scopeType: 'GLOBAL',
  scopeId: null,
  minValue: 2,
  maxValue: 10000,
  version: 1,
  createdAt: '2026-12-27T10:00:00Z',
  updatedAt: '2026-12-27T10:00:00Z',
  createdByAdminId: null,
  updatedByAdminId: null,
};

const mediaRule: PlatformRule = {
  ...sampleRule,
  id: '10000000-0000-4000-8000-000000000003',
  ruleKey: 'media.image.max_size_bytes',
  name: 'Max image upload size',
  description: 'Maximum uploaded image file size.',
  category: 'MEDIA',
  valueType: 'LONG',
  value: '10485760',
  enabled: true,
};

const booleanRule: PlatformRule = {
  ...sampleRule,
  id: '10000000-0000-4000-8000-000000000004',
  ruleKey: 'feature.calls.enabled',
  name: 'Calls enabled',
  description: 'Controls whether group calls are enabled.',
  category: 'FEATURE',
  valueType: 'BOOLEAN',
  value: 'false',
  enabled: true,
};

const unknownRule: PlatformRule = {
  ...sampleRule,
  id: '10000000-0000-4000-8000-000000000005',
  ruleKey: 'custom.future.limit',
  name: 'Future custom limit',
  description: 'Unknown rule key fallback check.',
  category: 'SECURITY',
  valueType: 'INTEGER',
  value: '42',
  enabled: false,
};

describe('AdminRulesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays friendly names, formatted values, technical keys, and supports enable/disable toggle', async () => {
    vi.mocked(adminRulesApi.listRules).mockResolvedValue([
      sampleRule,
      mediaRule,
      booleanRule,
      unknownRule,
    ]);
    vi.mocked(adminRulesApi.updateStatus).mockResolvedValue({
      ...sampleRule,
      enabled: false,
      version: 2,
    });

    render(<AdminRulesPage />);

    // Friendly names shown as primary titles, technical keys preserved as secondary text
    expect(await screen.findByText('Maximum Group Members')).toBeInTheDocument();
    expect(screen.getByText('group.size.max')).toBeInTheDocument();
    expect(screen.getByText('100 members')).toBeInTheDocument();

    expect(screen.getByText('Maximum Image Upload Size')).toBeInTheDocument();
    expect(screen.getByText('10 MB')).toBeInTheDocument();

    expect(screen.getByText('Group Calls')).toBeInTheDocument();
    expect(screen.getAllByText('Disabled').length).toBeGreaterThanOrEqual(2);

    // Unknown future key gracefully falls back to original ruleKey
    expect(screen.getAllByText('custom.future.limit').length).toBeGreaterThanOrEqual(1);

    // Toggle status via switch + confirmation dialog
    fireEvent.click(screen.getByRole('switch', { name: 'Disable Maximum Group Members' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(adminRulesApi.updateStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Disable rule' }));

    await waitFor(() => {
      expect(adminRulesApi.updateStatus).toHaveBeenCalledWith(sampleRule.id, false);
    });
    expect(confirmDialog).not.toBeInTheDocument();
    expect(screen.getByText('v2')).toBeInTheDocument();
  });

  it('opens and closes rule change history modal', async () => {
    vi.mocked(adminRulesApi.listRules).mockResolvedValue([sampleRule]);
    vi.mocked(adminRulesApi.getHistory).mockResolvedValue([
      {
        id: 'audit-1',
        ruleId: sampleRule.id,
        ruleKey: sampleRule.ruleKey,
        scopeType: 'GLOBAL',
        scopeId: null,
        action: 'UPDATED',
        previousValue: '50',
        newValue: '100',
        previousEnabled: true,
        newEnabled: true,
        revision: 2,
        actorAdminId: 'admin-123',
        createdAt: '2026-12-27T12:00:00Z',
      },
    ]);

    render(<AdminRulesPage />);
    expect(await screen.findByText('Maximum Group Members')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Maximum Group Members' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'History' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Change History: Maximum Group Members',
    });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent('UPDATED');
    expect(dialog).toHaveTextContent('admin-123');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(
      screen.queryByRole('dialog', { name: 'Change History: Maximum Group Members' }),
    ).not.toBeInTheDocument();
  });

  it('validates required fields in create rule modal', async () => {
    vi.mocked(adminRulesApi.listRules).mockResolvedValue([]);
    render(<AdminRulesPage />);

    await screen.findByText('No rules found');
    fireEvent.click(screen.getByRole('button', { name: 'New Rule' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Rule' }));

    expect(await screen.findByText(/Name, description, and value are required/i)).toBeInTheDocument();
    expect(adminRulesApi.createRule).not.toHaveBeenCalled();
  });

  it('surfaces API errors safely without crashing', async () => {
    vi.mocked(adminRulesApi.listRules).mockRejectedValue({
      isAxiosError: true,
      response: { status: 403, data: { message: 'Admin role required.' } },
    });

    render(<AdminRulesPage />);
    expect(await screen.findByText('Failed to load rules')).toBeInTheDocument();
  });
});
