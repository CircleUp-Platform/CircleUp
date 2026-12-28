import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { RefreshIcon, ScaleIcon } from '../../../shared/components/AdminIcons';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { PageHeader } from '../../../shared/components/PageHeader';
import { RowActionsMenu } from '../../../shared/components/RowActionsMenu';
import { ShortId } from '../../../shared/components/ShortId';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { EmptyState, ErrorState, TableSkeleton } from '../../../shared/components/TableStates';
import { ToggleSwitch } from '../../../shared/components/ToggleSwitch';
import { formatDisplayDate } from '../../../shared/utils/formatters';
import { adminRulesApi } from '../api/adminRulesApi';
import type {
  PlatformRule,
  PlatformRuleAudit,
  RuleCategory,
  RuleScopeType,
  RuleValueType,
} from '../types/ruleTypes';
import {
  formatRuleValue,
  getCategoryBadgeClass,
  getRuleDisplayName,
} from '../utils/ruleDisplay';

const CATEGORIES: RuleCategory[] = ['GROUP', 'USER', 'MEDIA', 'CALL', 'FEATURE', 'SECURITY'];
const SCOPES: RuleScopeType[] = ['GLOBAL', 'REGION', 'ORGANIZATION'];
const VALUE_TYPES: RuleValueType[] = ['BOOLEAN', 'INTEGER', 'LONG', 'STRING'];

export function AdminRulesPage() {
  const [rules, setRules] = useState<PlatformRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<RuleCategory | ''>('');
  const [scopeFilter, setScopeFilter] = useState<RuleScopeType | ''>('');
  const [search, setSearch] = useState('');

  const [selectedRule, setSelectedRule] = useState<PlatformRule | null>(null);
  const [history, setHistory] = useState<PlatformRuleAudit[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingRule, setEditingRule] = useState<PlatformRule | null>(null);
  const [formKey, setFormKey] = useState('');
  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formCategory, setFormCategory] = useState<RuleCategory>('GROUP');
  const [formValueType, setFormValueType] = useState<RuleValueType>('INTEGER');
  const [formValue, setFormValue] = useState('');
  const [formScopeType, setFormScopeType] = useState<RuleScopeType>('GLOBAL');
  const [formScopeId, setFormScopeId] = useState('');
  const [formEnabled, setFormEnabled] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [pendingToggleRule, setPendingToggleRule] = useState<PlatformRule | null>(null);
  const [toggling, setToggling] = useState(false);

  const formCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const historyCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  const isFormOpen = showCreateForm || Boolean(editingRule);
  const isHistoryOpen = Boolean(selectedRule);

  const loadRules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminRulesApi.listRules({
        category: categoryFilter,
        scopeType: scopeFilter,
        search,
      });
      setRules(data);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, scopeFilter, search]);

  useEffect(() => {
    let cancelled = false;
    async function fetchRules() {
      try {
        const data = await adminRulesApi.listRules({
          category: categoryFilter,
          scopeType: scopeFilter,
          search,
        });
        if (!cancelled) {
          setRules(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(normalizeApiError(err).message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void fetchRules();
    return () => {
      cancelled = true;
    };
  }, [categoryFilter, scopeFilter, search]);

  const resetForm = useCallback(() => {
    setShowCreateForm(false);
    setEditingRule(null);
    setFormKey('');
    setFormName('');
    setFormDesc('');
    setFormCategory('GROUP');
    setFormValueType('INTEGER');
    setFormValue('');
    setFormScopeType('GLOBAL');
    setFormScopeId('');
    setFormEnabled(false);
    setActionError(null);
  }, []);

  const closeHistory = useCallback(() => {
    setSelectedRule(null);
    setHistory([]);
  }, []);

  useEffect(() => {
    if (!isFormOpen && !isHistoryOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (isFormOpen) {
      formCloseBtnRef.current?.focus();
    } else if (isHistoryOpen) {
      historyCloseBtnRef.current?.focus();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (isFormOpen) {
          resetForm();
        } else if (isHistoryOpen) {
          closeHistory();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFormOpen, isHistoryOpen, resetForm, closeHistory]);

  const openHistory = async (rule: PlatformRule) => {
    setSelectedRule(rule);
    setHistoryLoading(true);
    setActionError(null);
    try {
      const rows = await adminRulesApi.getHistory(rule.id);
      setHistory(rows);
    } catch (err) {
      setActionError(normalizeApiError(err).message);
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const openEdit = (rule: PlatformRule) => {
    setEditingRule(rule);
    setShowCreateForm(false);
    setFormKey(rule.ruleKey);
    setFormName(rule.name);
    setFormDesc(rule.description);
    setFormCategory(rule.category);
    setFormValueType(rule.valueType);
    setFormValue(rule.value);
    setFormScopeType(rule.scopeType);
    setFormScopeId(rule.scopeId ?? '');
    setFormEnabled(rule.enabled);
    setActionError(null);
  };

  const confirmToggleStatus = async () => {
    if (!pendingToggleRule) return;
    const rule = pendingToggleRule;
    setActionError(null);
    setToggling(true);
    try {
      const updated = await adminRulesApi.updateStatus(rule.id, !rule.enabled);
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      if (selectedRule?.id === updated.id) {
        void openHistory(updated);
      }
      setPendingToggleRule(null);
    } catch (err) {
      setActionError(normalizeApiError(err).message);
      setPendingToggleRule(null);
    } finally {
      setToggling(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActionError(null);

    if (!formName.trim() || !formDesc.trim() || !formValue.trim()) {
      setActionError('Name, description, and value are required.');
      return;
    }
    if (!editingRule && !formKey.trim()) {
      setActionError('Rule key is required.');
      return;
    }
    if (!editingRule && formScopeType !== 'GLOBAL' && !formScopeId.trim()) {
      setActionError(`Scope ID is required for ${formScopeType} rules.`);
      return;
    }

    setSubmitting(true);
    try {
      if (editingRule) {
        await adminRulesApi.updateRule(editingRule.id, {
          name: formName.trim(),
          description: formDesc.trim(),
          value: formValue.trim(),
          minValue: editingRule.minValue,
          maxValue: editingRule.maxValue,
        });
      } else {
        await adminRulesApi.createRule({
          ruleKey: formKey.trim(),
          name: formName.trim(),
          description: formDesc.trim(),
          category: formCategory,
          valueType: formValueType,
          value: formValue.trim(),
          enabled: formEnabled,
          scopeType: formScopeType,
          scopeId: formScopeType === 'GLOBAL' ? null : formScopeId.trim(),
          minValue: null,
          maxValue: null,
        });
      }
      resetForm();
      await loadRules();
    } catch (err) {
      setActionError(normalizeApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setCategoryFilter('');
    setScopeFilter('');
  };

  const enabledCount = rules.filter((r) => r.enabled).length;
  const disabledCount = rules.length - enabledCount;
  const hasFilters = Boolean(search.trim() || categoryFilter || scopeFilter);

  return (
    <div className="cu-stack" aria-label="Platform Rules Catalog">
      <PageHeader
        id="platform-rules-heading"
        title="Platform Rules"
        description="Dynamic rules applied immediately across CircleUp without restarting services."
        actions={
          <>
            <button
              type="button"
              className="cu-btn cu-btn--sm"
              onClick={() => void loadRules()}
              disabled={loading}
            >
              <RefreshIcon size={14} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              className="cu-btn cu-btn--primary cu-btn--sm"
              onClick={() => {
                resetForm();
                setShowCreateForm(true);
              }}
            >
              New Rule
            </button>
          </>
        }
      />

      {actionError && !isFormOpen ? (
        <StatusNotice tone="danger" title="Action failed" message={actionError} />
      ) : null}

      <section className="cu-card" aria-label="Rule filters">
        <div className="cu-filter-grid cu-rules-filter-grid">
          <div className="cu-field">
            <label htmlFor="rules-search-input" className="cu-label">
              Search rules
            </label>
            <input
              id="rules-search-input"
              type="search"
              className="cu-input"
              aria-label="Search rules"
              placeholder="Search name, key, or description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="rules-category-filter" className="cu-label">
              Category
            </label>
            <select
              id="rules-category-filter"
              className="cu-input"
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as RuleCategory | '')}
            >
              <option value="">All Categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="rules-scope-filter" className="cu-label">
              Scope
            </label>
            <select
              id="rules-scope-filter"
              className="cu-input"
              aria-label="Filter by scope"
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as RuleScopeType | '')}
            >
              <option value="">All Scopes</option>
              {SCOPES.map((sc) => (
                <option key={sc} value={sc}>
                  {sc}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-filter-actions">
            {hasFilters ? (
              <button
                type="button"
                className="cu-btn cu-btn--ghost"
                onClick={handleResetFilters}
              >
                Reset
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <section className="cu-card" aria-labelledby="rules-table-heading">
        <div className="cu-panel-header">
          <div>
            <h2 id="rules-table-heading" className="cu-panel-title">
              Rules
            </h2>
            <p className="cu-panel-subtitle cu-tabular">
              {loading
                ? 'Loading rules catalog...'
                : `${rules.length} ${rules.length === 1 ? 'rule' : 'rules'} shown`}
            </p>
          </div>

          {!loading && !error && rules.length > 0 ? (
            <div className="cu-rules-summary-pills" aria-label="Rule status summary">
              <span className="cu-badge cu-badge--success cu-tabular">{enabledCount} enabled</span>
              <span className="cu-badge cu-badge--muted cu-tabular">{disabledCount} disabled</span>
            </div>
          ) : null}
        </div>

        {loading ? (
          <TableSkeleton rows={6} columns={7} />
        ) : error ? (
          <ErrorState
            title="Failed to load rules"
            message={error}
            onRetry={() => void loadRules()}
          />
        ) : rules.length === 0 ? (
          <EmptyState
            icon={<ScaleIcon size={20} />}
            title="No rules found"
            description="No platform rules match the current filters."
          />
        ) : (
          <div className="cu-table-wrap cu-table-wrap--sticky">
            <table className="cu-table cu-rules-table">
              <thead>
                <tr>
                  <th>Rule Name</th>
                  <th>Category</th>
                  <th>Scope</th>
                  <th>Current Value</th>
                  <th>Status</th>
                  <th>Revision</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => {
                  const displayName = getRuleDisplayName(rule);
                  const formattedValue = formatRuleValue(rule);
                  const isFallbackName = displayName === rule.ruleKey;

                  return (
                    <tr key={rule.id}>
                      <td className="cu-rules-name-cell">
                        <div className="cu-rules-display-name">{displayName}</div>
                        <div className="cu-rules-key-row">
                          <ShortId value={rule.ruleKey} head={rule.ruleKey.length} tail={0} label={`key ${rule.ruleKey}`} />
                        </div>
                        {isFallbackName && rule.name ? (
                          <div className="cu-rules-secondary-desc">{rule.name}</div>
                        ) : rule.description ? (
                          <div className="cu-rules-secondary-desc">{rule.description}</div>
                        ) : null}
                      </td>

                      <td>
                        <span className={getCategoryBadgeClass(rule.category)}>
                          {rule.category}
                        </span>
                      </td>

                      <td>
                        <div className="cu-rules-scope-cell">
                          <span className="cu-rules-scope-type">{rule.scopeType}</span>
                          {rule.scopeId ? (
                            <code className="cu-rules-scope-id">{rule.scopeId}</code>
                          ) : null}
                        </div>
                      </td>

                      <td>
                        {formattedValue.isBoolean ? (
                          <span
                            className={
                              formattedValue.boolValue
                                ? 'cu-badge cu-badge--success'
                                : 'cu-badge cu-badge--muted'
                            }
                          >
                            {formattedValue.label}
                          </span>
                        ) : (
                          <div className="cu-rules-value-cell">
                            <span className="cu-rules-value-label cu-tabular">
                              {formattedValue.label}
                            </span>
                            {formattedValue.showRawHint ? (
                              <span className="cu-rules-value-raw cu-tabular">
                                Raw: {rule.value} bytes
                              </span>
                            ) : null}
                          </div>
                        )}
                      </td>

                      <td>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                          <ToggleSwitch
                            checked={rule.enabled}
                            onChange={() => setPendingToggleRule(rule)}
                            disabled={toggling && pendingToggleRule?.id === rule.id}
                            label={`${rule.enabled ? 'Disable' : 'Enable'} ${displayName}`}
                          />
                          <span
                            className={
                              rule.enabled
                                ? 'cu-badge cu-badge--success'
                                : 'cu-badge cu-badge--muted'
                            }
                          >
                            {rule.enabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </div>
                      </td>

                      <td>
                        <span className="cu-rules-revision cu-tabular">v{rule.version}</span>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <RowActionsMenu
                          label={`Actions for ${displayName}`}
                          items={[
                            { label: 'Edit', onClick: () => openEdit(rule) },
                            { label: 'History', onClick: () => void openHistory(rule) },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingToggleRule)}
        title={
          pendingToggleRule?.enabled
            ? `Disable ${pendingToggleRule ? getRuleDisplayName(pendingToggleRule) : 'rule'}?`
            : `Enable ${pendingToggleRule ? getRuleDisplayName(pendingToggleRule) : 'rule'}?`
        }
        description={
          pendingToggleRule
            ? `Changes to "${pendingToggleRule.ruleKey}" take effect immediately across the platform without restarting services.`
            : ''
        }
        confirmLabel={pendingToggleRule?.enabled ? 'Disable rule' : 'Enable rule'}
        danger={Boolean(pendingToggleRule?.enabled)}
        busy={toggling}
        onConfirm={() => void confirmToggleStatus()}
        onCancel={() => setPendingToggleRule(null)}
      />

      {isFormOpen ? (
        <div
          className="cu-modal-backdrop"
          data-testid="rule-form-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              resetForm();
            }
          }}
        >
          <section
            className="cu-card cu-modal-dialog cu-rules-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rule-form-heading"
          >
            <div className="cu-panel-header">
              <div>
                <h2 id="rule-form-heading" className="cu-panel-title">
                  {editingRule ? `Edit ${getRuleDisplayName(editingRule)}` : 'Create Rule'}
                </h2>
                <p className="cu-panel-subtitle">
                  {editingRule
                    ? editingRule.ruleKey
                    : 'Define a new dynamic rule in the platform catalog.'}
                </p>
              </div>
              <button
                ref={formCloseBtnRef}
                type="button"
                className="cu-btn cu-btn--ghost cu-btn--sm"
                onClick={resetForm}
              >
                Close
              </button>
            </div>

            {actionError ? (
              <div style={{ marginBottom: 'var(--cu-space-4)' }}>
                <StatusNotice tone="danger" title="Action failed" message={actionError} />
              </div>
            ) : null}

            <form onSubmit={(e) => void handleSubmit(e)} className="cu-rules-form">
              <div className="cu-rules-form-grid">
                {!editingRule ? (
                  <div className="cu-field">
                    <label htmlFor="rule-form-key" className="cu-label">
                      Rule Key
                    </label>
                    <input
                      id="rule-form-key"
                      className="cu-input"
                      value={formKey}
                      onChange={(e) => setFormKey(e.target.value)}
                      placeholder="group.size.max"
                    />
                  </div>
                ) : null}

                <div className="cu-field">
                  <label htmlFor="rule-form-name" className="cu-label">
                    Name
                  </label>
                  <input
                    id="rule-form-name"
                    className="cu-input"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                  />
                </div>

                <div className="cu-field cu-rules-form-span-full">
                  <label htmlFor="rule-form-desc" className="cu-label">
                    Description
                  </label>
                  <input
                    id="rule-form-desc"
                    className="cu-input"
                    value={formDesc}
                    onChange={(e) => setFormDesc(e.target.value)}
                  />
                </div>

                {!editingRule ? (
                  <>
                    <div className="cu-field">
                      <label htmlFor="rule-form-category" className="cu-label">
                        Category
                      </label>
                      <select
                        id="rule-form-category"
                        className="cu-input"
                        value={formCategory}
                        onChange={(e) => setFormCategory(e.target.value as RuleCategory)}
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="cu-field">
                      <label htmlFor="rule-form-value-type" className="cu-label">
                        Value Type
                      </label>
                      <select
                        id="rule-form-value-type"
                        className="cu-input"
                        value={formValueType}
                        onChange={(e) => setFormValueType(e.target.value as RuleValueType)}
                      >
                        {VALUE_TYPES.map((vt) => (
                          <option key={vt} value={vt}>
                            {vt}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="cu-field">
                      <label htmlFor="rule-form-scope-type" className="cu-label">
                        Scope Type
                      </label>
                      <select
                        id="rule-form-scope-type"
                        className="cu-input"
                        value={formScopeType}
                        onChange={(e) => setFormScopeType(e.target.value as RuleScopeType)}
                      >
                        {SCOPES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>

                    {formScopeType !== 'GLOBAL' ? (
                      <div className="cu-field">
                        <label htmlFor="rule-form-scope-id" className="cu-label">
                          Scope ID
                        </label>
                        <input
                          id="rule-form-scope-id"
                          className="cu-input"
                          value={formScopeId}
                          onChange={(e) => setFormScopeId(e.target.value)}
                          placeholder="region or org id"
                        />
                      </div>
                    ) : null}
                  </>
                ) : null}

                <div className="cu-field">
                  <label htmlFor="rule-form-value" className="cu-label">
                    Value
                  </label>
                  <input
                    id="rule-form-value"
                    className="cu-input"
                    value={formValue}
                    onChange={(e) => setFormValue(e.target.value)}
                    placeholder="true / false / number"
                  />
                </div>

                {!editingRule ? (
                  <label className="cu-rules-checkbox-label">
                    <input
                      type="checkbox"
                      checked={formEnabled}
                      onChange={(e) => setFormEnabled(e.target.checked)}
                    />
                    <span>Enabled immediately</span>
                  </label>
                ) : null}
              </div>

              <div className="cu-rules-form-actions">
                <button type="button" className="cu-btn cu-btn--ghost" onClick={resetForm}>
                  Cancel
                </button>
                <button type="submit" className="cu-btn cu-btn--primary" disabled={submitting}>
                  {submitting ? 'Saving...' : 'Save Rule'}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {isHistoryOpen && selectedRule ? (
        <div
          className="cu-modal-backdrop"
          data-testid="rule-history-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeHistory();
            }
          }}
        >
          <section
            className="cu-card cu-modal-dialog cu-rules-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rule-history-heading"
          >
            <div className="cu-panel-header">
              <div>
                <h2 id="rule-history-heading" className="cu-panel-title">
                  Change History: {getRuleDisplayName(selectedRule)}
                </h2>
                <p className="cu-panel-subtitle">
                  <ShortId value={selectedRule.ruleKey} head={selectedRule.ruleKey.length} tail={0} label="rule key" />
                </p>
              </div>
              <button
                ref={historyCloseBtnRef}
                type="button"
                className="cu-btn cu-btn--ghost cu-btn--sm"
                onClick={closeHistory}
              >
                Close
              </button>
            </div>

            {historyLoading ? (
              <p className="cu-muted">Loading change history...</p>
            ) : history.length === 0 ? (
              <p className="cu-muted">No changes recorded yet.</p>
            ) : (
              <ul className="cu-rules-history-list">
                {history.map((entry) => (
                  <li key={entry.id} className="cu-rules-history-item">
                    <div className="cu-rules-history-top">
                      <div className="cu-rules-history-badges">
                        <span className="cu-badge cu-badge--primary">{entry.action}</span>
                        <span className="cu-rules-revision cu-tabular">v{entry.revision}</span>
                      </div>
                      <span className="cu-muted cu-tabular" style={{ fontSize: '0.78rem' }}>
                        {formatDisplayDate(entry.createdAt)}
                      </span>
                    </div>
                    <div className="cu-rules-history-change">
                      <code>{entry.previousValue ?? '∅'}</code>
                      <span aria-hidden="true">→</span>
                      <code>{entry.newValue ?? '∅'}</code>
                    </div>
                    <div className="cu-rules-history-actor">
                      Actor ID: <ShortId value={entry.actorAdminId} label="Actor ID" />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
