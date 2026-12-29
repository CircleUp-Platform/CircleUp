import { useEffect, useRef } from 'react';

export type AttachKind = 'document' | 'media' | 'camera' | 'audio';

interface AttachMenuProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onPick: (kind: AttachKind) => void;
  disabled?: boolean;
}

const ITEMS: Array<{ kind: AttachKind; label: string; color: string; icon: React.ReactNode }> = [
  {
    kind: 'document',
    label: 'Document',
    color: '#6366f1',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="8" y1="13" x2="16" y2="13" />
        <line x1="8" y1="17" x2="13" y2="17" />
      </svg>
    ),
  },
  {
    kind: 'media',
    label: 'Photos and videos',
    color: '#0ea5e9',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m21 15-5-5L5 21" />
      </svg>
    ),
  },
  {
    kind: 'camera',
    label: 'Camera',
    color: '#ec4899',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
        <circle cx="12" cy="13" r="3" />
      </svg>
    ),
  },
  {
    kind: 'audio',
    label: 'Audio',
    color: '#f59e0b',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
    ),
  },
];

export function AttachMenu({ open, onToggle, onClose, onPick, disabled }: AttachMenuProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDocClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDocClick);
    };
  }, [open, onClose]);

  return (
    <div className="cu-attach-wrap" ref={wrapRef}>
      {open && (
        <div className="cu-attach-menu" role="menu" aria-label="Attach menu">
          {ITEMS.map((item) => (
            <button
              key={item.kind}
              type="button"
              role="menuitem"
              className="cu-attach-item"
              onClick={() => {
                onPick(item.kind);
                onClose();
              }}
            >
              <span className="cu-attach-icon" style={{ background: item.color }}>
                {item.icon}
              </span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className={`cu-composer-icon-btn cu-plus-btn${open ? ' cu-plus-btn--open' : ''}`}
        aria-label={open ? 'Close attach menu' : 'Attach file'}
        aria-expanded={open}
        title="Attach"
        disabled={disabled}
        onClick={onToggle}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      </button>
    </div>
  );
}
