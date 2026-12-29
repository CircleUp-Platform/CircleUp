import { computePosition, flip, offset, shift } from '@floating-ui/dom';
import { useEffect, useRef, useState } from 'react';
import type { MessageResponse } from '../types/chat';
import { GoogleEmoji } from './GoogleEmoji';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

function MenuIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="cu-ctx-svg"
    >
      {children}
    </svg>
  );
}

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
              aria-label={`React ${em}`}
              onClick={() => {
                props.onReact(em);
                onClose();
              }}
            >
              <GoogleEmoji emoji={em} size={28} />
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
            <MenuIcon>
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </MenuIcon>
          </button>
        </div>

        <div className="cu-ctx-list">
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onReply(); onClose(); }}>
            <MenuIcon>
              <polyline points="9 17 4 12 9 7" />
              <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
            </MenuIcon>
            <span>Reply</span>
          </button>
          {props.isGroup && !props.isMine && (
            <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onReplyPrivately(); onClose(); }}>
              <MenuIcon>
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </MenuIcon>
              <span>Reply privately</span>
            </button>
          )}
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onForward(); onClose(); }}>
            <MenuIcon>
              <polyline points="15 17 20 12 15 7" />
              <path d="M4 18v-2a4 4 0 0 1 4-4h12" />
            </MenuIcon>
            <span>Forward</span>
          </button>
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onSelectForward(); onClose(); }}>
            <MenuIcon>
              <polyline points="9 11 12 14 22 4" />
              <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
            </MenuIcon>
            <span>Select</span>
          </button>
          {props.canCopy && (
            <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onCopy(); onClose(); }}>
              <MenuIcon>
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </MenuIcon>
              <span>Copy</span>
            </button>
          )}
          {props.canEdit && (
            <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onEdit(); onClose(); }}>
              <MenuIcon>
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </MenuIcon>
              <span>Edit</span>
            </button>
          )}
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onStar(); onClose(); }}>
            <MenuIcon>
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </MenuIcon>
            <span>{message.starredByMe ? 'Unstar' : 'Star'}</span>
          </button>
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onPin(); onClose(); }}>
            <MenuIcon>
              <path d="M12 17v5" />
              <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
            </MenuIcon>
            <span>{message.pinned ? 'Unpin' : 'Pin'}</span>
          </button>
          <button type="button" className="cu-ctx-item" role="menuitem" onClick={() => { props.onInfo(); onClose(); }}>
            <MenuIcon>
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </MenuIcon>
            <span>Info</span>
          </button>
          <button type="button" className="cu-ctx-item cu-ctx-item--danger" role="menuitem" onClick={() => { props.onDelete(); onClose(); }}>
            <MenuIcon>
              <path d="M3 6h18" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </MenuIcon>
            <span>Delete</span>
          </button>
        </div>
      </div>
    </div>
  );
}
