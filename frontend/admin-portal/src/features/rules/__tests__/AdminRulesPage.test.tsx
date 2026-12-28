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

describe('AdminRulesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads and displays rules and supports enable/disable toggle', async () => {
    vi.mocked(adminRulesApi.listRules).mockResolvedValue([sampleRule]);
    vi.mocked(adminRulesApi.updateStatus).mockResolvedValue({
      ...sampleRule,
      enabled: false,
      version: 2,
    });

    render(<AdminRulesPage />);

    expect(await screen.findByText('group.size.max')).toBeInTheDocument();
    expect(screen.getByText('Enabled')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));

    await waitFor(() => {
      expect(adminRulesApi.updateStatus).toHaveBeenCalledWith(sampleRule.id, false);
    });
    expect(await screen.findByText('Disabled')).toBeInTheDocument();
  });

  it('validates required fields in create rule form', async () => {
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
