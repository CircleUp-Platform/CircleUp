import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { StatusNotice } from '../../../shared/components/StatusNotice';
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

function formatTimestamp(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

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

  async function openUserDetails(userId: string) {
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

  function closeDetails() {
    setSelectedUserId(null);
    setSelectedUser(null);
    setDetailError(null);
    setPendingAction(null);
  }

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
        setSuccess(`Role for ${updated.email} updated to ${updated.role}.`);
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
      <section className="cu-overview-hero" aria-labelledby="admin-users-heading">
        <div className="cu-overview-copy">
          <div className="cu-overview-kicker">
            <span className="cu-badge cu-badge--primary">Identity Administration</span>
          </div>
          <h1 id="admin-users-heading" className="cu-overview-title">
            User Management
          </h1>
          <p className="cu-overview-subtitle">
            Search registered CircleUp accounts, inspect status, and manage account access and
            platform roles. Authoritative safety rules are enforced by Auth Service.
          </p>
        </div>
      </section>

      {error ? <StatusNotice tone="danger" title="Unable to load users" message={error} /> : null}
      {success ? <StatusNotice tone="neutral" title="Update complete" message={success} /> : null}

      <section className="cu-card" aria-label="User search and filters">
        <form
          onSubmit={handleSearchSubmit}
          className="cu-filter-grid"
        >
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
                  {option.label}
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

          <button type="submit" className="cu-btn cu-btn--primary">
            Search
          </button>
          <button type="button" className="cu-btn cu-btn--ghost" onClick={handleClearFilters}>
            Reset
          </button>
        </form>
      </section>

      <div className={selectedUserId ? 'cu-master-detail cu-master-detail--open' : 'cu-master-detail'}>
        <section className="cu-card" aria-labelledby="users-table-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="users-table-heading" className="cu-panel-title">
                Registered Users
              </h2>
              <p className="cu-panel-subtitle">
                {data ? `${data.totalElements} account(s) matched` : 'Loading accounts...'}
              </p>
            </div>
            <button
              type="button"
              className="cu-btn cu-btn--sm"
              onClick={() => void refreshUsers()}
              disabled={loading}
            >
              Refresh
            </button>
          </div>

          {loading ? (
            <p className="cu-muted">Loading users...</p>
          ) : items.length === 0 ? (
            <p className="cu-muted">No users match the current filters.</p>
          ) : (
            <div className="cu-table-wrap">
              <table className="cu-table">
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Email</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Role</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Status</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Verified</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Created</th>
                    <th style={{ padding: '0.6rem 0.5rem', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((user) => (
                    <tr
                      key={user.id}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        background:
                          selectedUserId === user.id ? 'var(--bg-elevated, transparent)' : undefined,
                      }}
                    >
                      <td style={{ padding: '0.7rem 0.5rem', fontWeight: 500 }}>{user.email}</td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        <span className={roleBadgeClass(user.role)}>{user.role}</span>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        <span
                          className={
                            user.enabled ? 'cu-badge cu-badge--success' : 'cu-badge cu-badge--danger'
                          }
                        >
                          {user.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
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
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.85rem' }}>
                        {formatTimestamp(user.createdAt)}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', textAlign: 'right' }}>
                        <button
                          type="button"
                          className="cu-btn cu-btn--sm"
                          onClick={() => void openUserDetails(user.id)}
                        >
                          View details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data && data.totalElements > 0 ? (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: '1rem',
                gap: '0.75rem',
              }}
            >
              <span className="cu-muted" style={{ fontSize: '0.875rem' }}>
                Page {data.page + 1} of {totalPages}
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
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
          <section className="cu-card" aria-labelledby="user-detail-heading">
            <div className="cu-panel-header">
              <div>
                <h2 id="user-detail-heading" className="cu-panel-title">
                  User Details
                </h2>
                <p className="cu-panel-subtitle">Account metadata and access controls.</p>
              </div>
              <button type="button" className="cu-btn cu-btn--ghost cu-btn--sm" onClick={closeDetails}>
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
                <dl
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'auto 1fr',
                    gap: '0.5rem 1rem',
                    margin: 0,
                    fontSize: '0.9rem',
                  }}
                >
                  <dt className="cu-muted">User ID</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    <code>{selectedUser.id}</code>
                  </dd>

                  <dt className="cu-muted">Email</dt>
                  <dd style={{ margin: 0, fontWeight: 500 }}>{selectedUser.email}</dd>

                  <dt className="cu-muted">Role</dt>
                  <dd style={{ margin: 0 }}>
                    <span className={roleBadgeClass(selectedUser.role)}>{selectedUser.role}</span>
                  </dd>

                  <dt className="cu-muted">Status</dt>
                  <dd style={{ margin: 0 }}>
                    <span
                      className={
                        selectedUser.enabled
                          ? 'cu-badge cu-badge--success'
                          : 'cu-badge cu-badge--danger'
                      }
                    >
                      {selectedUser.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </dd>

                  <dt className="cu-muted">Email Verified</dt>
                  <dd style={{ margin: 0 }}>{selectedUser.emailVerified ? 'Yes' : 'No'}</dd>

                  <dt className="cu-muted">Created</dt>
                  <dd style={{ margin: 0 }}>{formatTimestamp(selectedUser.createdAt)}</dd>

                  <dt className="cu-muted">Updated</dt>
                  <dd style={{ margin: 0 }}>{formatTimestamp(selectedUser.updatedAt)}</dd>
                </dl>

                <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '0.25rem 0' }} />

                <div className="cu-stack">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <div>
                      <strong>Account Status</strong>
                      <p className="cu-muted" style={{ margin: 0, fontSize: '0.825rem' }}>
                        Disable or re-enable sign-in access for this account.
                      </p>
                    </div>
                    <button
                      type="button"
                      className={
                        selectedUser.enabled ? 'cu-btn cu-btn--danger cu-btn--sm' : 'cu-btn cu-btn--primary cu-btn--sm'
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
                            {option.label}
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
                    style={{
                      border: '1px solid var(--border)',
                      padding: '0.85rem',
                    }}
                  >
                    <strong id="confirm-action-heading">Confirm change</strong>
                    <p className="cu-muted" style={{ margin: '0.4rem 0 0.75rem', fontSize: '0.875rem' }}>
                      {pendingAction.kind === 'status'
                        ? pendingAction.targetEnabled
                          ? `Enable account ${selectedUser.email}? The user will be allowed to sign in again.`
                          : `Disable account ${selectedUser.email}? The user will be blocked from signing in.`
                        : `Change role for ${selectedUser.email} from ${selectedUser.role} to ${pendingAction.targetRole}?`}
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
        ) : null}
      </div>
    </div>
  );
}
