import { useCallback, useEffect, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { adminRulesApi } from '../api/adminRulesApi';
import type {
  PlatformRule,
  PlatformRuleAudit,
  RuleCategory,
  RuleScopeType,
  RuleValueType,
} from '../types/ruleTypes';

const CATEGORIES: RuleCategory[] = ['GROUP', 'USER', 'MEDIA', 'CALL', 'FEATURE', 'SECURITY'];
const SCOPES: RuleScopeType[] = ['GLOBAL', 'REGION', 'ORGANIZATION'];
const VALUE_TYPES: RuleValueType[] = ['BOOLEAN', 'INTEGER', 'LONG', 'STRING'];

function formatDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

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

  const resetForm = () => {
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

  const handleToggleStatus = async (rule: PlatformRule) => {
    setActionError(null);
    try {
      const updated = await adminRulesApi.updateStatus(rule.id, !rule.enabled);
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      if (selectedRule?.id === updated.id) {
        void openHistory(updated);
      }
    } catch (err) {
      setActionError(normalizeApiError(err).message);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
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

  return (
    <section aria-label="Platform Rules Catalog">
      <div className="cu-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <div>
          <h1 style={{ margin: 0 }}>Platform Rules Catalog</h1>
          <p style={{ margin: '0.25rem 0 0', opacity: 0.75 }}>
            Manage dynamic, database-backed platform rules. Changes take effect immediately without restart.
          </p>
        </div>
        <button
          type="button"
          className="cu-btn cu-btn-primary"
          onClick={() => {
            resetForm();
            setShowCreateForm(true);
          }}
        >
          New Rule
        </button>
      </div>

      {actionError && <StatusNotice tone="danger" title="Action failed" message={actionError} />}

      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <input
          type="search"
          aria-label="Search rules"
          placeholder="Search key, name, or description..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as RuleCategory | '')}
        >
          <option value="">All Categories</option>
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
        <select
          aria-label="Filter by scope"
          value={scopeFilter}
          onChange={(e) => setScopeFilter(e.target.value as RuleScopeType | '')}
        >
          <option value="">All Scopes</option>
          {SCOPES.map((sc) => (
            <option key={sc} value={sc}>{sc}</option>
          ))}
        </select>
      </div>

      {(showCreateForm || editingRule) && (
        <form onSubmit={(e) => void handleSubmit(e)} style={{ border: '1px solid var(--cu-border, #ddd)', borderRadius: 8, padding: '1rem', marginBottom: '1rem' }}>
          <h2 style={{ marginTop: 0 }}>{editingRule ? `Edit ${editingRule.ruleKey}` : 'Create Rule'}</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
            {!editingRule && (
              <label>
                Rule Key
                <input value={formKey} onChange={(e) => setFormKey(e.target.value)} placeholder="group.size.max" />
              </label>
            )}
            <label>
              Name
              <input value={formName} onChange={(e) => setFormName(e.target.value)} />
            </label>
            <label>
              Description
              <input value={formDesc} onChange={(e) => setFormDesc(e.target.value)} />
            </label>
            {!editingRule && (
              <>
                <label>
                  Category
                  <select value={formCategory} onChange={(e) => setFormCategory(e.target.value as RuleCategory)}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label>
                  Value Type
                  <select value={formValueType} onChange={(e) => setFormValueType(e.target.value as RuleValueType)}>
                    {VALUE_TYPES.map((vt) => <option key={vt} value={vt}>{vt}</option>)}
                  </select>
                </label>
                <label>
                  Scope Type
                  <select value={formScopeType} onChange={(e) => setFormScopeType(e.target.value as RuleScopeType)}>
                    {SCOPES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                {formScopeType !== 'GLOBAL' && (
                  <label>
                    Scope ID
                    <input value={formScopeId} onChange={(e) => setFormScopeId(e.target.value)} placeholder="region or org id" />
                  </label>
                )}
              </>
            )}
            <label>
              Value
              <input value={formValue} onChange={(e) => setFormValue(e.target.value)} placeholder="true / false / number" />
            </label>
            {!editingRule && (
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input type="checkbox" checked={formEnabled} onChange={(e) => setFormEnabled(e.target.checked)} />
                Enabled
              </label>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
            <button type="submit" disabled={submitting}>{submitting ? 'Saving...' : 'Save Rule'}</button>
            <button type="button" onClick={resetForm}>Cancel</button>
          </div>
        </form>
      )}

      {loading && <StatusNotice title="Loading rules" message="Fetching platform rules catalog..." />}
      {!loading && error && <StatusNotice tone="danger" title="Failed to load rules" message={error} />}
      {!loading && !error && rules.length === 0 && (
        <StatusNotice title="No rules found" message="No platform rules match the current filters." />
      )}

      {!loading && !error && rules.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Rule Key</th>
                <th style={{ textAlign: 'left' }}>Category</th>
                <th style={{ textAlign: 'left' }}>Scope</th>
                <th style={{ textAlign: 'left' }}>Value</th>
                <th style={{ textAlign: 'left' }}>Status</th>
                <th style={{ textAlign: 'left' }}>Rev</th>
                <th style={{ textAlign: 'left' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.id}>
                  <td>
                    <strong>{rule.ruleKey}</strong>
                    <div style={{ fontSize: '0.85em', opacity: 0.75 }}>{rule.name}</div>
                  </td>
                  <td>{rule.category}</td>
                  <td>{rule.scopeType}{rule.scopeId ? ` (${rule.scopeId})` : ''}</td>
                  <td><code>{rule.value}</code> <span style={{ fontSize: '0.8em', opacity: 0.65 }}>{rule.valueType}</span></td>
                  <td>{rule.enabled ? 'Enabled' : 'Disabled'}</td>
                  <td>v{rule.version}</td>
                  <td style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => openEdit(rule)}>Edit</button>
                    <button type="button" onClick={() => void handleToggleStatus(rule)}>
                      {rule.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button type="button" onClick={() => void openHistory(rule)}>History</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedRule && (
        <aside aria-label="Rule change history" style={{ marginTop: '1.25rem', border: '1px solid var(--cu-border, #ddd)', borderRadius: 8, padding: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0 }}>Change History: {selectedRule.ruleKey}</h2>
            <button type="button" onClick={() => setSelectedRule(null)}>Close</button>
          </div>
          {historyLoading && <p>Loading change history...</p>}
          {!historyLoading && history.length === 0 && <p>No changes recorded yet.</p>}
          {!historyLoading && history.length > 0 && (
            <ul>
              {history.map((entry) => (
                <li key={entry.id}>
                  <strong>{entry.action}</strong> (v{entry.revision}) — {entry.previousValue ?? '∅'} → {entry.newValue ?? '∅'} by <code>{entry.actorAdminId}</code> at {formatDate(entry.createdAt)}
                </li>
              ))}
            </ul>
          )}
        </aside>
      )}
    </section>
  );
}
