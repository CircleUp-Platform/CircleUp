import { useState } from 'react';
import { shortenId } from '../utils/formatters';
import { CheckIcon, CopyIcon } from './AdminIcons';

interface ShortIdProps {
  value: string | null | undefined;
  fallback?: string;
  head?: number;
  tail?: number;
  label?: string;
}

export function ShortId({
  value,
  fallback = '—',
  head = 8,
  tail = 4,
  label = 'ID',
}: ShortIdProps) {
  const [copied, setCopied] = useState(false);

  if (!value) {
    return <span className="cu-muted">{fallback}</span>;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <span className="cu-short-id" title={value}>
      <code className="cu-short-id-code">{shortenId(value, head, tail)}</code>
      <button
        type="button"
        className="cu-icon-btn cu-icon-btn--xs"
        onClick={() => void handleCopy()}
        aria-label={copied ? `Copied ${label}` : `Copy ${label} ${value}`}
        title={copied ? 'Copied' : `Copy ${label}`}
      >
        {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
      </button>
    </span>
  );
}
