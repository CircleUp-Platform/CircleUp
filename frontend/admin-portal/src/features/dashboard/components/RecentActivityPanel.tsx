import { ActivityIcon } from '../../../shared/components/AdminIcons';

export interface AdminActivityRecord {
  id: string;
  actor: string;
  action: string;
  timestamp: string;
  target?: string;
}

interface RecentActivityPanelProps {
  records: AdminActivityRecord[];
}

export function RecentActivityPanel({ records }: RecentActivityPanelProps) {
  if (records.length === 0) {
    return (
      <div className="cu-empty-state">
        <span className="cu-empty-icon" aria-hidden="true">
          <ActivityIcon size={20} />
        </span>
        <h3 className="cu-empty-title">No recent admin activity yet.</h3>
        <p className="cu-empty-desc">
          Administrative and security events will appear here as they are recorded.
        </p>
      </div>
    );
  }

  return (
    <ul className="cu-activity-list" aria-label="Recent admin activity">
      {records.map((record) => (
        <li key={record.id} className="cu-activity-row">
          <div>
            <strong>{record.action}</strong>
            <p className="cu-service-detail">
              {record.actor}
              {record.target ? ` · ${record.target}` : ''}
            </p>
          </div>
          <span className="cu-service-role cu-tabular">{record.timestamp}</span>
        </li>
      ))}
    </ul>
  );
}
