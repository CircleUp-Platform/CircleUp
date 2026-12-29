import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { RefreshIcon, UsersIcon } from '../../../shared/components/AdminIcons';
import { PageHeader } from '../../../shared/components/PageHeader';
import { RowActionsMenu } from '../../../shared/components/RowActionsMenu';
import { ShortId } from '../../../shared/components/ShortId';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { EmptyState, ErrorState, TableSkeleton } from '../../../shared/components/TableStates';
import { formatDisplayDate, formatRoleLabel } from '../../../shared/utils/formatters';
import { adminUsersApi } from '../api/adminUsersApi';
import {
  ROLE_OPTIONS,
  type AdminUserPageResponse,
  type AdminUserResponse,
  type PlatformRole,
  type UserSortDirection,
} from '../types/userTypes';

const PAGE_SIZE = 20;

type PendingAction =
  | { kind: 'status'; targetEnabled: boolean }
  | { kind: 'role'; targetRole: PlatformRole };

function formatUserError(error: unknown, fallback: string): string {
  const normalized = normalizeApiError(error);
  if (normalized.status === 401) {
    return 'Your administrator session has expired. Please sign in again.';
  }
  if (normalized.status === 403) {
    return 'Administrator privileges are required to manage users.';
  }
  if (normalized.status === 409) {
    return normalized.message || 'This action was blocked by an administrator safety rule.';
  }
  if (normalized.status === 400) {
    return normalized.message || 'Invalid request. Please check your input and try again.';
  }
  return normalized.message || fallback;
}

function roleBadgeClass(role: string): string {
  return role === 'ROLE_ADMIN' ? 'cu-badge cu-badge--primary' : 'cu-badge cu-badge--muted';
}

export function AdminUsersPage() {
  const [emailInput, setEmailInput] = useState('');
  const [emailFilter, setEmailFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState<PlatformRole | ''>('');
  const [enabledFilter, setEnabledFilter] = useState<'all' | 'true' | 'false'>('all');
  const [sortDirection, setSortDirection] = useState<UserSortDirection>('desc');
  const [page, setPage] = useState(0);

  const [data, setData] = useState<AdminUserPageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<AdminUserResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [selectedRole, setSelectedRole] = useState<PlatformRole>('ROLE_USER');
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [mutating, setMutating] = useState(false);

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  const fetchUsers = useCallback(async () => {
    return adminUsersApi.listUsers({
      email: emailFilter || undefined,
      role: roleFilter || undefined,
      enabled: enabledFilter === 'all' ? undefined : enabledFilter === 'true',
      sort: sortDirection,
      page,
      size: PAGE_SIZE,
    });
  }, [emailFilter, roleFilter, enabledFilter, sortDirection, page]);

  async function refreshUsers() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchUsers();
      setData(response);
    } catch (err) {
      setError(formatUserError(err, 'Failed to load users.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetchUsers()
      .then((response) => {
        if (!active) return;
        setData(response);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(formatUserError(err, 'Failed to load users.'));
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchUsers]);

  async function openUserDetails(userId: string, trigger?: HTMLButtonElement | null) {
    if (trigger) {
      lastTriggerRef.current = trigger;
    }
    setSelectedUserId(userId);
    setSelectedUser(null);
    setDetailError(null);
    setSuccess(null);
    setPendingAction(null);
    setDetailLoading(true);
    try {
      const user = await adminUsersApi.getUser(userId);
      setSelectedUser(user);
      setSelectedRole(user.role === 'ROLE_ADMIN' ? 'ROLE_ADMIN' : 'ROLE_USER');
    } catch (err) {
      setDetailError(formatUserError(err, 'Failed to load user details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  const closeDetails = useCallback(() => {
    if (mutating) return;
    setSelectedUserId(null);
    setSelectedUser(null);
    setDetailError(null);
    setPendingAction(null);
    lastTriggerRef.current?.focus();
  }, [mutating]);

  useEffect(() => {
    if (!selectedUserId) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !mutating) {
        event.preventDefault();
        closeDetails();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedUserId, mutating, closeDetails]);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setEmailFilter(emailInput.trim());
  }

  function handleClearFilters() {
    setEmailInput('');
    setEmailFilter('');
    setRoleFilter('');
    setEnabledFilter('all');
    setSortDirection('desc');
    setPage(0);
  }

  function applyUpdatedUser(updated: AdminUserResponse) {
    setSelectedUser(updated);
    setSelectedRole(updated.role === 'ROLE_ADMIN' ? 'ROLE_ADMIN' : 'ROLE_USER');
    setData((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
          }
        : prev,
    );
  }

  async function handleConfirmAction() {
    if (!selectedUser || !pendingAction || mutating) return;

    setMutating(true);
    setDetailError(null);
    setSuccess(null);
    try {
      if (pendingAction.kind === 'status') {
        const updated = await adminUsersApi.updateStatus(
          selectedUser.id,
          pendingAction.targetEnabled,
        );
        applyUpdatedUser(updated);
        setSuccess(
          updated.enabled
            ? `User ${updated.email} has been enabled.`
            : `User ${updated.email} has been disabled.`,
        );
      } else {
        const updated = await adminUsersApi.updateRole(selectedUser.id, pendingAction.targetRole);
        applyUpdatedUser(updated);
        setSuccess(`Role for ${updated.email} updated to ${formatRoleLabel(updated.role)}.`);
      }
      setPendingAction(null);
    } catch (err) {
      setDetailError(formatUserError(err, 'Unable to update user account.'));
    } finally {
      setMutating(false);
    }
  }

  const items = data?.items ?? [];
  const totalPages = Math.max(data?.totalPages ?? 1, 1);

  return (
    <div className="cu-stack">
      <PageHeader
        id="admin-users-heading"
        title="Users"
        description="Search registered accounts, inspect status, and manage access and roles."
        actions={
          <button
            type="button"
            className="cu-btn cu-btn--sm"
            onClick={() => void refreshUsers()}
            disabled={loading}
          >
            <RefreshIcon size={14} />
            <span>Refresh</span>
          </button>
        }
      />

      {error ? (
        <ErrorState
          title="Unable to load users"
          message={error}
          onRetry={() => void refreshUsers()}
        />
      ) : null}
      {success ? <StatusNotice tone="neutral" title="Update complete" message={success} /> : null}

      <section className="cu-card" aria-label="User search and filters">
        <form onSubmit={handleSearchSubmit} className="cu-filter-grid">
          <div className="cu-field">
            <label htmlFor="users-search-email" className="cu-label">
              Search by email
            </label>
            <input
              id="users-search-email"
              type="text"
              className="cu-input"
              placeholder="user@example.com"
              value={emailInput}
              onChange={(event) => setEmailInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="users-filter-role" className="cu-label">
              Role
            </label>
            <select
              id="users-filter-role"
              className="cu-input"
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value as PlatformRole | '');
                setPage(0);
              }}
            >
              <option value="">All roles</option>
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {formatRoleLabel(option.value)}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="users-filter-enabled" className="cu-label">
              Account status
            </label>
            <select
              id="users-filter-enabled"
              className="cu-input"
              value={enabledFilter}
              onChange={(event) => {
                setEnabledFilter(event.target.value as 'all' | 'true' | 'false');
                setPage(0);
              }}
            >
              <option value="all">All statuses</option>
              <option value="true">Enabled</option>
              <option value="false">Disabled</option>
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="users-sort-direction" className="cu-label">
              Created order
            </label>
            <select
              id="users-sort-direction"
              className="cu-input"
              value={sortDirection}
              onChange={(event) => {
                setSortDirection(event.target.value as UserSortDirection);
                setPage(0);
              }}
            >
              <option value="desc">Newest first</option>
              <option value="asc">Oldest first</option>
            </select>
          </div>

          <div className="cu-filter-actions">
            <button type="submit" className="cu-btn cu-btn--primary">
              Search
            </button>
            <button type="button" className="cu-btn cu-btn--ghost" onClick={handleClearFilters}>
              Reset
            </button>
          </div>
        </form>
      </section>

      <section className="cu-card" aria-labelledby="users-table-heading">
        <div className="cu-panel-header">
          <div>
            <h2 id="users-table-heading" className="cu-panel-title">
              Registered Users
            </h2>
            <p className="cu-panel-subtitle cu-tabular">
              {data ? `${data.totalElements} account(s) matched` : 'Loading accounts...'}
            </p>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} columns={6} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<UsersIcon size={20} />}
            title="No users found"
            description="No users match the current filters."
          />
        ) : (
          <div className="cu-table-wrap cu-table-wrap--sticky">
            <table className="cu-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Verified</th>
                  <th>Created</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((user) => (
                  <tr
                    key={user.id}
                    style={{
                      background:
                        selectedUserId === user.id ? 'var(--cu-color-surface-hover)' : undefined,
                    }}
                  >
                    <td style={{ fontWeight: 500 }}>{user.email}</td>
                    <td>
                      <span className={roleBadgeClass(user.role)}>{formatRoleLabel(user.role)}</span>
                    </td>
                    <td>
                      <span
                        className={
                          user.enabled ? 'cu-badge cu-badge--success' : 'cu-badge cu-badge--muted'
                        }
                      >
                        {user.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </td>
                    <td>
                      <span
                        className={
                          user.emailVerified
                            ? 'cu-badge cu-badge--success'
                            : 'cu-badge cu-badge--warning'
                        }
                      >
                        {user.emailVerified ? 'Verified' : 'Unverified'}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.84rem', whiteSpace: 'nowrap' }}>
                      {formatDisplayDate(user.createdAt)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <RowActionsMenu
                        label={`Actions for ${user.email}`}
                        items={[
                          {
                            label: 'View details',
                            onClick: () => void openUserDetails(user.id),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.totalElements > 0 ? (
          <div className="cu-pagination">
            <span className="cu-muted cu-tabular" style={{ fontSize: '0.84rem' }}>
              Page {data.page + 1} of {totalPages}
            </span>
            <div className="cu-filter-actions">
              <button
                type="button"
                className="cu-btn cu-btn--sm"
                disabled={!data.hasPrevious || loading}
                onClick={() => setPage((prev) => Math.max(prev - 1, 0))}
              >
                Previous
              </button>
              <button
                type="button"
                className="cu-btn cu-btn--sm"
                disabled={!data.hasNext || loading}
                onClick={() => setPage((prev) => prev + 1)}
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {selectedUserId ? (
        <div
          className="cu-modal-backdrop"
          data-testid="user-details-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeDetails();
            }
          }}
        >
          <section
            className="cu-card cu-modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-detail-heading"
          >
            <div className="cu-panel-header">
              <div>
                <h2 id="user-detail-heading" className="cu-panel-title">
                  User Details
                </h2>
                <p className="cu-panel-subtitle">Account metadata and access controls.</p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                className="cu-btn cu-btn--ghost cu-btn--sm"
                onClick={closeDetails}
                disabled={mutating}
              >
                Close
              </button>
            </div>

            {detailError ? (
              <StatusNotice tone="danger" title="Action failed" message={detailError} />
            ) : null}

            {detailLoading ? (
              <p className="cu-muted">Loading user details...</p>
            ) : selectedUser ? (
              <div className="cu-stack">
                <dl className="cu-detail-list">
                  <dt>User ID</dt>
                  <dd>
                    <ShortId value={selectedUser.id} label="User ID" />
                  </dd>

                  <dt>Email</dt>
                  <dd style={{ fontWeight: 500 }}>{selectedUser.email}</dd>

                  <dt>Role</dt>
                  <dd>
                    <span className={roleBadgeClass(selectedUser.role)}>
                      {formatRoleLabel(selectedUser.role)}
                    </span>
                  </dd>

                  <dt>Status</dt>
                  <dd>
                    <span
                      className={
                        selectedUser.enabled
                          ? 'cu-badge cu-badge--success'
                          : 'cu-badge cu-badge--muted'
                      }
                    >
                      {selectedUser.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </dd>

                  <dt>Email Verified</dt>
                  <dd>{selectedUser.emailVerified ? 'Yes' : 'No'}</dd>

                  <dt>Created</dt>
                  <dd className="cu-tabular">{formatDisplayDate(selectedUser.createdAt)}</dd>

                  <dt>Updated</dt>
                  <dd className="cu-tabular">{formatDisplayDate(selectedUser.updatedAt)}</dd>
                </dl>

                <hr className="cu-divider" />

                <div className="cu-stack" style={{ gap: 'var(--cu-space-4)' }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.75rem',
                    }}
                  >
                    <div>
                      <strong>Account Status</strong>
                      <p className="cu-muted" style={{ margin: 0, fontSize: '0.825rem' }}>
                        Disable or re-enable sign-in access for this account.
                      </p>
                    </div>
                    <button
                      type="button"
                      className={
                        selectedUser.enabled
                          ? 'cu-btn cu-btn--danger cu-btn--sm'
                          : 'cu-btn cu-btn--primary cu-btn--sm'
                      }
                      disabled={mutating}
                      onClick={() => {
                        setDetailError(null);
                        setPendingAction({
                          kind: 'status',
                          targetEnabled: !selectedUser.enabled,
                        });
                      }}
                    >
                      {selectedUser.enabled ? 'Disable user' : 'Enable user'}
                    </button>
                  </div>

                  <div className="cu-field">
                    <label htmlFor="detail-role-select" className="cu-label">
                      Platform Role
                    </label>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <select
                        id="detail-role-select"
                        className="cu-input"
                        value={selectedRole}
                        disabled={mutating}
                        onChange={(event) => setSelectedRole(event.target.value as PlatformRole)}
                      >
                        {ROLE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {formatRoleLabel(option.value)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="cu-btn cu-btn--sm"
                        disabled={mutating || selectedRole === selectedUser.role}
                        onClick={() => {
                          setDetailError(null);
                          setPendingAction({
                            kind: 'role',
                            targetRole: selectedRole,
                          });
                        }}
                      >
                        Change role
                      </button>
                    </div>
                  </div>
                </div>

                {pendingAction ? (
                  <div
                    role="alertdialog"
                    aria-labelledby="confirm-action-heading"
                    className="cu-card"
                    style={{ padding: '0.85rem' }}
                  >
                    <strong id="confirm-action-heading">Confirm change</strong>
                    <p
                      className="cu-muted"
                      style={{ margin: '0.4rem 0 0.75rem', fontSize: '0.875rem' }}
                    >
                      {pendingAction.kind === 'status'
                        ? pendingAction.targetEnabled
                          ? `Enable account ${selectedUser.email}? The user will be allowed to sign in again.`
                          : `Disable account ${selectedUser.email}? The user will be blocked from signing in.`
                        : `Change role for ${selectedUser.email} from ${formatRoleLabel(selectedUser.role)} to ${formatRoleLabel(pendingAction.targetRole)}?`}
                    </p>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button
                        type="button"
                        className={
                          pendingAction.kind === 'status' && !pendingAction.targetEnabled
                            ? 'cu-btn cu-btn--danger cu-btn--sm'
                            : 'cu-btn cu-btn--primary cu-btn--sm'
                        }
                        disabled={mutating}
                        onClick={() => void handleConfirmAction()}
                      >
                        {mutating ? 'Saving...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        className="cu-btn cu-btn--ghost cu-btn--sm"
                        disabled={mutating}
                        onClick={() => setPendingAction(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}
