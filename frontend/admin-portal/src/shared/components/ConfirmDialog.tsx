import { useEffect, useRef } from 'react';
import { CloseIcon } from './AdminIcons';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    cancelBtnRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) {
        onCancel();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="cu-modal-backdrop"
      data-testid="confirm-dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <section
        className="cu-card cu-modal-dialog cu-confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cu-confirm-title"
        aria-describedby="cu-confirm-desc"
      >
        <div className="cu-panel-header">
          <h2 id="cu-confirm-title" className="cu-panel-title">
            {title}
          </h2>
          <button
            type="button"
            className="cu-icon-btn"
            aria-label="Close"
            disabled={busy}
            onClick={onCancel}
          >
            <CloseIcon size={16} />
          </button>
        </div>
        <p id="cu-confirm-desc" className="cu-confirm-desc">
          {description}
        </p>
        <div className="cu-confirm-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="cu-btn cu-btn--ghost"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? 'cu-btn cu-btn--danger' : 'cu-btn cu-btn--primary'}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Applying...' : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
