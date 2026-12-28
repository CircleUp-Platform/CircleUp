import type { PlatformRule, RuleCategory } from '../types/ruleTypes';

export const RULE_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  'call.duration.max_minutes': 'Maximum Call Duration',
  'call.participants.max': 'Maximum Call Participants',
  'feature.calls.enabled': 'Group Calls',
  'feature.registration.enabled': 'User Registration',
  'group.join.max_age': 'Maximum Joining Age',
  'group.join.min_age': 'Minimum Joining Age',
  'group.size.max': 'Maximum Group Members',
  'group.size.min': 'Minimum Group Members',
  'media.group.storage_quota_bytes': 'Group Media Storage Limit',
  'media.image.max_size_bytes': 'Maximum Image Upload Size',
  'user.minor.guardian_consent.required': 'Guardian Consent for Minor Accounts',
  'user.registration.max_age': 'Maximum Registration Age',
  'user.registration.min_age': 'Minimum Registration Age',
};

export function getRuleDisplayName(rule: Pick<PlatformRule, 'ruleKey'>): string {
  return RULE_DISPLAY_NAMES[rule.ruleKey] ?? rule.ruleKey;
}

function formatNumber(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${formatNumber(bytes)} ${bytes === 1 ? 'byte' : 'bytes'}`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${formatNumber(Number(kb.toFixed(1)))} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${formatNumber(Number(mb.toFixed(1)))} MB`;
  }
  const gb = mb / 1024;
  return `${formatNumber(Number(gb.toFixed(2)))} GB`;
}

export interface FormattedRuleValue {
  label: string;
  isBoolean: boolean;
  boolValue?: boolean;
  showRawHint: boolean;
}

export function formatRuleValue(
  rule: Pick<PlatformRule, 'ruleKey' | 'valueType' | 'value'>,
): FormattedRuleValue {
  const raw = rule.value.trim();

  if (rule.valueType === 'BOOLEAN') {
    const enabled = raw.toLowerCase() === 'true';
    return {
      label: enabled ? 'Enabled' : 'Disabled',
      isBoolean: true,
      boolValue: enabled,
      showRawHint: false,
    };
  }

  if (rule.valueType === 'INTEGER' || rule.valueType === 'LONG') {
    const num = Number(raw);
    if (!Number.isFinite(num)) {
      return { label: raw, isBoolean: false, showRawHint: false };
    }

    if (rule.ruleKey.endsWith('_bytes')) {
      return { label: formatBytes(num), isBoolean: false, showRawHint: true };
    }
    if (rule.ruleKey.endsWith('.max_minutes')) {
      return {
        label: `${formatNumber(num)} ${num === 1 ? 'minute' : 'minutes'}`,
        isBoolean: false,
        showRawHint: false,
      };
    }
    if (rule.ruleKey === 'call.participants.max') {
      return {
        label: `${formatNumber(num)} ${num === 1 ? 'participant' : 'participants'}`,
        isBoolean: false,
        showRawHint: false,
      };
    }
    if (rule.ruleKey === 'group.size.max' || rule.ruleKey === 'group.size.min') {
      return {
        label: `${formatNumber(num)} ${num === 1 ? 'member' : 'members'}`,
        isBoolean: false,
        showRawHint: false,
      };
    }
    if (rule.ruleKey.endsWith('.min_age') || rule.ruleKey.endsWith('.max_age')) {
      return {
        label: `${formatNumber(num)} ${num === 1 ? 'year' : 'years'}`,
        isBoolean: false,
        showRawHint: false,
      };
    }

    return { label: formatNumber(num), isBoolean: false, showRawHint: false };
  }

  return { label: raw, isBoolean: false, showRawHint: false };
}

export function getCategoryBadgeClass(category: RuleCategory): string {
  switch (category) {
    case 'GROUP':
    case 'CALL':
      return 'cu-badge cu-badge--primary';
    case 'USER':
    case 'FEATURE':
      return 'cu-badge cu-badge--success';
    case 'SECURITY':
      return 'cu-badge cu-badge--warning';
    case 'MEDIA':
    default:
      return 'cu-badge';
  }
}
