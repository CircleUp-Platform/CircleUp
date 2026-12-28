import { useEffect, useRef, type ReactNode } from 'react';
import { CloseIcon } from './AdminIcons';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  testId?: string;
}

export function Drawer({
  open,
  onClose,
  titleId,
  title,
  subtitle,
  children,
  testId,
}: DrawerProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="cu-drawer-backdrop"
      data-testid={testId ?? 'cu-drawer-backdrop'}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        className="cu-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="cu-drawer-header">
          <div className="cu-drawer-header-copy">
            <h2 id={titleId} className="cu-panel-title">
              {title}
            </h2>
            {subtitle ? <div className="cu-panel-subtitle">{subtitle}</div> : null}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="cu-btn cu-btn--ghost cu-btn--sm"
            onClick={onClose}
            aria-label="Close"
          >
            <CloseIcon size={15} />
            <span>Close</span>
          </button>
        </div>
        <div className="cu-drawer-body">{children}</div>
      </section>
    </div>
  );
}
