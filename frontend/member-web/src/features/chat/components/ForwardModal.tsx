import { useMemo, useState } from 'react';
import type { ConversationResponse } from '../types/chat';

interface ForwardModalProps {
  conversations: ConversationResponse[];
  getTitle: (c: ConversationResponse) => string;
  count: number;
  onConfirm: (targetConversationIds: string[]) => Promise<void>;
  onClose: () => void;
}

export function ForwardModal({
  conversations,
  getTitle,
  count,
  onConfirm,
  onClose,
}: ForwardModalProps) {
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => getTitle(c).toLowerCase().includes(q));
  }, [conversations, getTitle, query]);

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmit = async () => {
    if (selectedIds.size === 0 || busy) return;
    setBusy(true);
    try {
      await onConfirm(Array.from(selectedIds));
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cu-chat__modal-backdrop" role="dialog" aria-modal="true" aria-label="Forward messages" onClick={onClose}>
      <div className="cu-chat__modal" onClick={(e) => e.stopPropagation()}>
        <div className="cu-chat__item-row">
          <strong>Forward {count} {count === 1 ? 'message' : 'messages'}</strong>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={onClose}>
            Close
          </button>
        </div>
        <input
          type="search"
          className="cu-input"
          placeholder="Search chats..."
          aria-label="Search destination chats"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', maxHeight: '16rem', overflowY: 'auto' }}>
          {filtered.map((c) => (
            <label
              key={c.conversationId}
              className="cu-chat__item"
              style={{ borderRadius: '0.4rem', border: '1px solid var(--cu-color-border)', cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                checked={selectedIds.has(c.conversationId)}
                onChange={() => toggle(c.conversationId)}
              />
              <span className="cu-chat__item-name">{getTitle(c)}</span>
            </label>
          ))}
        </div>
        <button
          type="button"
          className="cu-btn cu-btn--primary"
          disabled={selectedIds.size === 0 || busy}
          onClick={() => void handleSubmit()}
        >
          {busy ? 'Forwarding...' : `Forward to ${selectedIds.size} ${selectedIds.size === 1 ? 'chat' : 'chats'}`}
        </button>
      </div>
    </div>
  );
}
