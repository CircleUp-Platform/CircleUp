import type { GroupSummary } from '../../groups/types';

interface LocationGroupSelectorProps {
  groups: GroupSummary[];
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
  disabled?: boolean;
}

export function LocationGroupSelector({
  groups,
  selectedGroupId,
  onSelectGroup,
  disabled = false,
}: LocationGroupSelectorProps) {
  return (
    <div className="cu-field" style={{ maxWidth: '24rem', width: '100%' }}>
      <label htmlFor="location-group-select" className="cu-label">
        Group
      </label>
      <select
        id="location-group-select"
        className="cu-input"
        value={selectedGroupId ?? ''}
        onChange={(event) => onSelectGroup(event.target.value)}
        disabled={disabled || groups.length === 0}
      >
        {groups.length === 0 ? (
          <option value="">No groups available</option>
        ) : (
          groups.map((group) => (
            <option key={group.groupId} value={group.groupId}>
              {group.name}
            </option>
          ))
        )}
      </select>
    </div>
  );
}
