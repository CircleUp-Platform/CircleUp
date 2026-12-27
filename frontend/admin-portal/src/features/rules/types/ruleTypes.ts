export type RuleCategory = 'GROUP' | 'USER' | 'MEDIA' | 'CALL' | 'FEATURE' | 'SECURITY';
export type RuleValueType = 'BOOLEAN' | 'INTEGER' | 'LONG' | 'STRING';
export type RuleScopeType = 'GLOBAL' | 'REGION' | 'ORGANIZATION';
export type RuleAuditAction = 'CREATED' | 'UPDATED' | 'ENABLED' | 'DISABLED';

export interface PlatformRule {
  id: string;
  ruleKey: string;
  name: string;
  description: string;
  category: RuleCategory;
  valueType: RuleValueType;
  value: string;
  enabled: boolean;
  scopeType: RuleScopeType;
  scopeId: string | null;
  minValue: number | null;
  maxValue: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdByAdminId: string | null;
  updatedByAdminId: string | null;
}

export interface PlatformRuleAudit {
  id: string;
  ruleId: string;
  ruleKey: string;
  scopeType: RuleScopeType;
  scopeId: string | null;
  action: RuleAuditAction;
  previousValue: string | null;
  newValue: string | null;
  previousEnabled: boolean | null;
  newEnabled: boolean | null;
  revision: number;
  actorAdminId: string;
  createdAt: string;
}

export interface ListRulesParams {
  category?: RuleCategory | '';
  scopeType?: RuleScopeType | '';
  scopeId?: string;
  enabled?: boolean | '';
  search?: string;
}

export interface CreateRulePayload {
  ruleKey: string;
  name: string;
  description: string;
  category: RuleCategory;
  valueType: RuleValueType;
  value: string;
  enabled: boolean;
  scopeType: RuleScopeType;
  scopeId: string | null;
  minValue: number | null;
  maxValue: number | null;
}

export interface UpdateRulePayload {
  name: string;
  description: string;
  value: string;
  minValue: number | null;
  maxValue: number | null;
}
