import type { ReactNode } from 'react';
import { AlertCircleIcon, RefreshIcon } from './AdminIcons';

interface TableSkeletonProps {
  rows?: number;
  columns?: number;
}

export function TableSkeleton({ rows = 5, columns = 5 }: TableSkeletonProps) {
  return (
    <div className="cu-skeleton-table" role="status" aria-label="Loading data">
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div
          key={rowIndex}
          className="cu-skeleton-row"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }).map((__, colIndex) => (
            <span
              key={colIndex}
              className="cu-skeleton-bar"
              style={{ width: colIndex === 0 ? '82%' : colIndex === columns - 1 ? '55%' : '68%' }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CardSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="cu-stats-grid" role="status" aria-label="Loading metrics">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="cu-stat-card">
          <span className="cu-skeleton-bar" style={{ width: '58%', height: '0.75rem' }} />
          <span className="cu-skeleton-bar" style={{ width: '40%', height: '1.75rem' }} />
          <span className="cu-skeleton-bar" style={{ width: '74%', height: '0.7rem' }} />
        </div>
      ))}
    </div>
  );
}

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="cu-empty-state">
      {icon ? (
        <span className="cu-empty-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <h3 className="cu-empty-title">{title}</h3>
      <p className="cu-empty-desc">{description}</p>
      {action ? <div>{action}</div> : null}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Unable to load data',
  message,
  onRetry,
}: ErrorStateProps) {
  return (
    <div className="cu-error-state" role="alert">
      <div className="cu-error-state-main">
        <span className="cu-error-state-icon" aria-hidden="true">
          <AlertCircleIcon size={18} />
        </span>
        <div>
          <strong className="cu-error-state-title">{title}</strong>
          <p className="cu-error-state-message">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <button type="button" className="cu-btn cu-btn--sm" onClick={onRetry}>
          <RefreshIcon size={14} />
          <span>Retry</span>
        </button>
      ) : null}
    </div>
  );
}
