import { computePosition, flip, offset, shift } from '@floating-ui/dom';
import { useEffect, useRef, useState } from 'react';
import type { MessageResponse } from '../types/chat';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

interface MessageContextMenuProps {
  message: MessageResponse;
  anchorRect: { left: number; top: number; right: number; bottom: number };
  isGroup: boolean;
  isMine: boolean;
  canCopy: boolean;
  canEdit: boolean;
  onReact: (emoji: string) => void;
  onOpenFullEmojiPicker: () => void;
  onReply: () => void;
  onReplyPrivately: () => void;
  onForward: () => void;
  onSelectForward: () => void;
  onCopy: () => void;
  onEdit: () => void;
  onStar: () => void;
  onPin: () => void;
  onInfo: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function MessageContextMenu(props: MessageContextMenuProps) {
  const { message, anchorRect, onClose } = props;
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const virtualEl = {
      getBoundingClientRect: () => ({
        x: anchorRect.left,
        y: anchorRect.top,
        left: anchorRect.left,
        top: anchorRect.top,
        right: anchorRect.right,
        bottom: anchorRect.bottom,
        width: Math.max(1, anchorRect.right - anchorRect.left),
        height: Math.max(1, anchorRect.bottom - anchorRect.top),
      }),
    };
    void computePosition(virtualEl, el, {
      placement: 'bottom-start',
      middleware: [offset(8), flip({ padding: 12 }), shift({ padding: 12 })],
    }).then(({ x, y }) => {
      setCoords({ x, y });
    });
  }, [anchorRect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="cu-ctx-backdrop" onClick={onClose}>
      <div
        ref={menuRef}
        className="cu-ctx-sheet"
        role="menu"
        style={
          coords
            ? { left: coords.x, top: coords.y, visibility: 'visible' }
            : { left: anchorRect.left, top: anchorRect.top, visibility: 'hidden' }
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cu-ctx-react-pill">
          {QUICK_REACTIONS.map((em) => (
            <button
              key={em}
              type="button"
              className="cu-ctx-react-btn"
              onClick={() => {
                props.onReact(em);
                onClose();
              }}
            >
              {em}
            </button>
          ))}
          <button
            type="button"
            className="cu-ctx-react-btn cu-ctx-react-plus"
            aria-label="More reactions"
            title="More reactions"
            onClick={() => {
              props.onOpenFullEmojiPicker();
              onClose();
            }}
          >
            +
          </button>
        </div>

        <div className="cu-ctx-list">
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onReply(); onClose(); }}>
            <span>↩</span><span>Reply</span>
          </button>
          {props.isGroup && !props.isMine && (
            <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onReplyPrivately(); onClose(); }}>
              <span>💬</span><span>Reply privately</span>
            </button>
          )}
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onForward(); onClose(); }}>
            <span>↱</span><span>Forward</span>
          </button>
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onSelectForward(); onClose(); }}>
            <span>☑</span><span>Select messages</span>
          </button>
          {props.canCopy && (
            <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onCopy(); onClose(); }}>
              <span>📋</span><span>Copy</span>
            </button>
          )}
          {props.canEdit && (
            <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onEdit(); onClose(); }}>
              <span>✏️</span><span>Edit</span>
            </button>
          )}
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onStar(); onClose(); }}>
            <span>⭐</span><span>{message.starredByMe ? 'Unstar' : 'Star'}</span>
          </button>
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onPin(); onClose(); }}>
            <span>📌</span><span>{message.pinned ? 'Unpin' : 'Pin'}</span>
          </button>
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onInfo(); onClose(); }}>
            <span>ℹ️</span><span>Info</span>
          </button>
          <button type="button" className="cu-ctx-item cu-ctx-item--danger" role="menuitem" onClick={() => { props.onDelete(); onClose(); }}>
            <span>🗑️</span><span>Delete</span>
          </button>
        </div>
      </div>
    </div>
  );
}
