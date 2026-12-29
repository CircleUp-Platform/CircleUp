import { refreshAccessTokenSingleFlight } from '../../../shared/api/httpClient';
import { tokenStorage } from '../../../shared/auth/tokenStorage';
import type { ChatBroadcastEvent } from '../types/chat';

export type ChatEventHandler = (event: ChatBroadcastEvent) => void;

export interface ChatStompClient {
  connect: () => Promise<void>;
  subscribeConversation: (conversationId: string, handler: ChatEventHandler) => () => void;
  disconnect: () => void;
  isConnected: () => boolean;
}

export function serializeStompFrame(
  command: string,
  headers: Record<string, string> = {},
  body = '',
): string {
  const headerLines = Object.entries(headers).map(([k, v]) => `${k}:${v}`);
  const headerBlock = headerLines.length > 0 ? `${headerLines.join('\n')}\n` : '';
  return `${command}\n${headerBlock}\n${body}\0`;
}

export function conversationTopic(conversationId: string): string {
  return `/topic/conversations.${conversationId}.messages`;
}

function buildWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/chat/ws`;
}

export function createChatStompClient(options: {
  url?: string;
  getAccessToken?: () => string | null;
  refreshAccessToken?: () => Promise<string | null>;
  onConnectionChange?: (connected: boolean) => void;
  onReconnected?: () => void;
  onError?: (message: string) => void;
} = {}): ChatStompClient {
  const getToken = options.getAccessToken ?? (() => tokenStorage.getAccessToken());
  const refreshToken = options.refreshAccessToken ?? refreshAccessTokenSingleFlight;
  let socket: WebSocket | null = null;
  let connected = false;
  let hasConnectedOnce = false;
  let authErrorSeen = false;
  let intentional = false;
  let seq = 0;
  let buffer = '';
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempts = 0;

  const subs = new Map<string, { id: string; dest: string; handlers: Set<ChatEventHandler> }>();
  const subToConv = new Map<string, string>();

  const send = (cmd: string, headers: Record<string, string> = {}, body = '') => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(serializeStompFrame(cmd, headers, body));
    }
  };

  const handleData = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    buffer += raw;
    while (true) {
      const idx = buffer.indexOf('\0');
      if (idx < 0) {
        if (/^[\r\n]+$/.test(buffer)) buffer = '';
        break;
      }
      const chunk = buffer.slice(0, idx).replace(/^\r?\n+/, '');
      buffer = buffer.slice(idx + 1);
      if (!chunk) continue;
      const sep = chunk.indexOf('\n\n');
      const head = sep >= 0 ? chunk.slice(0, sep) : chunk;
      const body = sep >= 0 ? chunk.slice(sep + 2) : '';
      const lines = head.split(/\r?\n/);
      const command = lines[0]?.trim();
      const headers: Record<string, string> = {};
      for (let i = 1; i < lines.length; i++) {
        const c = lines[i].indexOf(':');
        if (c > 0) headers[lines[i].slice(0, c).trim()] = lines[i].slice(c + 1).trim();
      }
      if (command === 'CONNECTED') {
        const isReconnect = hasConnectedOnce;
        connected = true;
        hasConnectedOnce = true;
        authErrorSeen = false;
        attempts = 0;
        options.onConnectionChange?.(true);
        subs.forEach((s) => send('SUBSCRIBE', { id: s.id, destination: s.dest }));
        if (isReconnect) {
          options.onReconnected?.();
        }
      } else if (command === 'MESSAGE') {
        const convId = headers.subscription ? subToConv.get(headers.subscription) : undefined;
        const sub = convId ? subs.get(convId) : undefined;
        if (!sub) continue;
        try {
          const parsed = JSON.parse(body) as ChatBroadcastEvent;
          sub.handlers.forEach((h) => h(parsed));
        } catch {
          options.onError?.('Received malformed chat event.');
        }
      } else if (command === 'ERROR') {
        const msg = headers.message || 'Chat WebSocket error.';
        if (/jwt|token|auth|unauth|401|expired/i.test(msg)) {
          authErrorSeen = true;
        }
        options.onError?.(msg);
      }
    }
  };

  const connect = (): Promise<void> => {
    if (connected && socket && socket.readyState === WebSocket.OPEN) return Promise.resolve();
    const token = getToken();
    if (!token) {
      return Promise.reject(new Error('Authentication token required for chat.'));
    }
    intentional = false;
    buffer = '';
    const ws = new WebSocket(options.url ?? buildWsUrl());
    socket = ws;
    return new Promise((resolve, reject) => {
      let settled = false;
      ws.onopen = () => {
        send('CONNECT', {
          'accept-version': '1.2',
          host: window.location.host || 'localhost',
          Authorization: `Bearer ${token.trim()}`,
        });
      };
      ws.onmessage = (ev) => {
        handleData(ev.data);
        if (!settled && connected) {
          settled = true;
          resolve();
        }
      };
      ws.onerror = () => {
        options.onError?.('Chat WebSocket connection error.');
      };
      ws.onclose = () => {
        const wasConnected = connected;
        connected = false;
        socket = null;
        if (wasConnected) options.onConnectionChange?.(false);
        if (!settled) {
          settled = true;
          reject(new Error('Chat WebSocket closed.'));
        }
        if (!intentional && subs.size > 0) {
          attempts += 1;
          const delayMs = authErrorSeen
            ? 500
            : Math.min(30_000, 1500 * Math.pow(2, Math.min(attempts - 1, 4)));
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            void (async () => {
              if (authErrorSeen || attempts >= 2) {
                try {
                  await refreshToken();
                } catch {
                  // let next retry or unauthorized handler take over
                }
              }
              await connect().catch(() => {});
            })();
          }, delayMs);
        }
      };
    });
  };

  const subscribeConversation = (conversationId: string, handler: ChatEventHandler) => {
    let sub = subs.get(conversationId);
    if (!sub) {
      sub = { id: `chat-sub-${++seq}`, dest: conversationTopic(conversationId), handlers: new Set() };
      subs.set(conversationId, sub);
      subToConv.set(sub.id, conversationId);
      if (connected) send('SUBSCRIBE', { id: sub.id, destination: sub.dest });
    }
    sub.handlers.add(handler);
    return () => {
      const cur = subs.get(conversationId);
      if (!cur) return;
      cur.handlers.delete(handler);
      if (cur.handlers.size === 0) {
        subs.delete(conversationId);
        subToConv.delete(cur.id);
        if (connected) send('UNSUBSCRIBE', { id: cur.id });
      }
    };
  };

  const disconnect = () => {
    intentional = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (socket && socket.readyState === WebSocket.OPEN && connected) send('DISCONNECT');
    try { socket?.close(); } catch { /* ignore */ }
    connected = false;
    socket = null;
    subs.clear();
    subToConv.clear();
    options.onConnectionChange?.(false);
  };

  return { connect, subscribeConversation, disconnect, isConnected: () => connected };
}
