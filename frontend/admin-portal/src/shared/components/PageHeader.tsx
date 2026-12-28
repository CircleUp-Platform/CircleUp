import type { ReactNode } from 'react';

interface PageHeaderProps {
  id?: string;
  title: string;
  description: string;
  actions?: ReactNode;
  meta?: ReactNode;
}

export function PageHeader({ id, title, description, actions, meta }: PageHeaderProps) {
  return (
    <header className="cu-page-header" aria-labelledby={id}>
      <div className="cu-page-header-copy">
        <div className="cu-page-header-title-row">
          <h1 id={id} className="cu-page-title">
            {title}
          </h1>
          {meta}
        </div>
        <p className="cu-page-description">{description}</p>
      </div>
      {actions ? <div className="cu-page-header-actions">{actions}</div> : null}
    </header>
  );
}
