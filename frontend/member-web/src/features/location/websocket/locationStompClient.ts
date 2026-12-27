import { tokenStorage } from '../../../shared/auth/tokenStorage';
import type { LocationBroadcastEvent } from '../types/location';

export type LocationEventHandler = (event: LocationBroadcastEvent) => void;
export type StompErrorHandler = (message: string) => void;
export type ConnectionStateHandler = (connected: boolean) => void;

export interface ParsedStompFrame {
  command: string;
  headers: Record<string, string>;
  body: string;
}

export interface LocationStompClientOptions {
  url?: string;
  getAccessToken?: () => string | null;
  webSocketFactory?: (url: string) => WebSocket;
  reconnectDelayMs?: number;
  maxReconnectAttempts?: number;
  onError?: StompErrorHandler;
  onConnectionChange?: ConnectionStateHandler;
}

export interface LocationStompClient {
  connect: () => Promise<void>;
  subscribeGroup: (groupId: string, onEvent: LocationEventHandler) => () => void;
  unsubscribeGroup: (groupId: string) => void;
  disconnect: () => void;
  isConnected: () => boolean;
}

const VALID_EVENT_TYPES = new Set(['LOCATION_UPDATED', 'SESSION_STOPPED', 'SESSION_EXPIRED']);

export function buildLocationWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/location/ws`;
}

export function groupLocationTopic(groupId: string): string {
  return `/topic/groups.${groupId}.location`;
}

export function serializeStompFrame(
  command: string,
  headers: Record<string, string> = {},
  body = '',
): string {
  const headerLines = Object.entries(headers).map(([key, value]) => `${key}:${value}`);
  const headerBlock = headerLines.length > 0 ? `${headerLines.join('\n')}\n` : '';
  return `${command}\n${headerBlock}\n${body}\0`;
}

export function parseStompFrame(rawFrame: string): ParsedStompFrame | null {
  const cleaned = rawFrame.replace(/^\r?\n+/, '');
  if (!cleaned) {
    return null;
  }

  const separator = cleaned.includes('\r\n\r\n') ? '\r\n\r\n' : '\n\n';
  const sepIndex = cleaned.indexOf(separator);
  const head = sepIndex >= 0 ? cleaned.slice(0, sepIndex) : cleaned;
  const body = sepIndex >= 0 ? cleaned.slice(sepIndex + separator.length) : '';

  const lines = head.split(/\r?\n/);
  const command = lines[0]?.trim();
  if (!command) {
    return null;
  }

  const headers: Record<string, string> = {};
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim();
      const value = line.slice(colonIdx + 1).trim();
      headers[key] = value;
    }
  }

  return { command, headers, body };
}

function parseLocationEvent(body: string): LocationBroadcastEvent | null {
  if (!body.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(body) as Partial<LocationBroadcastEvent>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.eventType !== 'string' ||
      !VALID_EVENT_TYPES.has(parsed.eventType) ||
      typeof parsed.groupId !== 'string' ||
      typeof parsed.userId !== 'string' ||
      typeof parsed.timestamp !== 'string'
    ) {
      return null;
    }
    return parsed as LocationBroadcastEvent;
  } catch {
    return null;
  }
}

interface GroupSubscription {
  id: string;
  destination: string;
  handlers: Set<LocationEventHandler>;
}

/**
 * Dependency-free STOMP 1.2 WebSocket client for CircleUp Location Service.
 * Authenticates via the STOMP CONNECT Authorization header using the in-memory
 * access token and never places JWTs in URLs or logs.
 */
export function createLocationStompClient(
  options: LocationStompClientOptions = {},
): LocationStompClient {
  const getAccessToken = options.getAccessToken ?? (() => tokenStorage.getAccessToken());
  const webSocketFactory = options.webSocketFactory ?? ((url: string) => new WebSocket(url));
  const reconnectDelayMs = options.reconnectDelayMs ?? 3000;
  const maxReconnectAttempts = options.maxReconnectAttempts ?? 5;

  let socket: WebSocket | null = null;
  let connected = false;
  let intentionalDisconnect = false;
  let connectPromise: Promise<void> | null = null;
  let resolveConnect: (() => void) | null = null;
  let rejectConnect: ((err: Error) => void) | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;
  let subSeq = 0;
  let buffer = '';
  let generation = 0;

  const subscriptionsByGroup = new Map<string, GroupSubscription>();
  const groupBySubscriptionId = new Map<string, string>();

  function clearReconnectTimer(): void {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function sendFrame(command: string, headers: Record<string, string> = {}, body = ''): void {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(serializeStompFrame(command, headers, body));
    }
  }

  function sendSubscribe(sub: GroupSubscription): void {
    sendFrame('SUBSCRIBE', {
      id: sub.id,
      destination: sub.destination,
    });
  }

  function settleConnectError(message: string): void {
    const reject = rejectConnect;
    resolveConnect = null;
    rejectConnect = null;
    connectPromise = null;
    reject?.(new Error(message));
  }

  function settleConnectSuccess(): void {
    const resolve = resolveConnect;
    resolveConnect = null;
    rejectConnect = null;
    connectPromise = null;
    resolve?.();
  }

  function scheduleReconnect(): void {
    if (
      intentionalDisconnect ||
      reconnectDelayMs <= 0 ||
      reconnectAttempts >= maxReconnectAttempts ||
      subscriptionsByGroup.size === 0
    ) {
      return;
    }
    clearReconnectTimer();
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void openConnection().catch(() => {
        // Error already forwarded via onError.
      });
    }, reconnectDelayMs);
  }

  function handleFrame(frame: ParsedStompFrame): void {
    if (frame.command === 'CONNECTED') {
      connected = true;
      reconnectAttempts = 0;
      options.onConnectionChange?.(true);
      subscriptionsByGroup.forEach((sub) => sendSubscribe(sub));
      settleConnectSuccess();
      return;
    }

    if (frame.command === 'MESSAGE') {
      const subId = frame.headers.subscription;
      const groupId = subId ? groupBySubscriptionId.get(subId) : undefined;
      if (!groupId) {
        return;
      }
      const sub = subscriptionsByGroup.get(groupId);
      if (!sub || sub.handlers.size === 0) {
        return;
      }
      const event = parseLocationEvent(frame.body);
      if (!event) {
        options.onError?.('Received malformed location event payload.');
        return;
      }
      sub.handlers.forEach((handler) => handler(event));
      return;
    }

    if (frame.command === 'ERROR') {
      const message = frame.headers.message || 'WebSocket STOMP error.';
      options.onError?.(message);
      if (!connected) {
        settleConnectError(message);
      }
    }
  }

  function handleRawData(data: unknown): void {
    if (typeof data !== 'string') {
      return;
    }
    buffer += data;

    while (true) {
      const nullIdx = buffer.indexOf('\0');
      if (nullIdx < 0) {
        // Drop pure heartbeat newlines so buffer does not grow unboundedly.
        if (/^[\r\n]+$/.test(buffer)) {
          buffer = '';
        }
        break;
      }
      const rawFrame = buffer.slice(0, nullIdx);
      buffer = buffer.slice(nullIdx + 1);
      const parsed = parseStompFrame(rawFrame);
      if (parsed) {
        handleFrame(parsed);
      }
    }
  }

  function openConnection(): Promise<void> {
    if (connected && socket && socket.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (connectPromise) {
      return connectPromise;
    }

    const token = getAccessToken();
    if (!token || !token.trim()) {
      const msg = 'Authentication token is required to connect to live location updates.';
      options.onError?.(msg);
      return Promise.reject(new Error(msg));
    }

    intentionalDisconnect = false;
    clearReconnectTimer();
    buffer = '';
    const activeGen = ++generation;
    const wsUrl = options.url ?? buildLocationWebSocketUrl();

    connectPromise = new Promise<void>((resolve, reject) => {
      resolveConnect = resolve;
      rejectConnect = reject;

      let ws: WebSocket;
      try {
        ws = webSocketFactory(wsUrl);
      } catch {
        settleConnectError('Failed to open WebSocket connection.');
        return;
      }
      socket = ws;

      ws.onopen = () => {
        if (activeGen !== generation) {
          return;
        }
        sendFrame('CONNECT', {
          'accept-version': '1.2',
          host: window.location.host || 'localhost',
          Authorization: `Bearer ${token.trim()}`,
        });
      };

      ws.onmessage = (event) => {
        if (activeGen !== generation) {
          return;
        }
        handleRawData(event.data);
      };

      ws.onerror = () => {
        if (activeGen !== generation) {
          return;
        }
        options.onError?.('WebSocket connection error.');
      };

      ws.onclose = () => {
        if (activeGen !== generation) {
          return;
        }
        const wasConnected = connected;
        connected = false;
        socket = null;
        buffer = '';
        if (wasConnected) {
          options.onConnectionChange?.(false);
        }
        if (connectPromise) {
          settleConnectError('WebSocket connection closed before STOMP CONNECTED.');
        }
        scheduleReconnect();
      };
    });

    return connectPromise;
  }

  function unsubscribeGroup(groupId: string): void {
    const sub = subscriptionsByGroup.get(groupId);
    if (!sub) {
      return;
    }
    subscriptionsByGroup.delete(groupId);
    groupBySubscriptionId.delete(sub.id);
    if (connected) {
      sendFrame('UNSUBSCRIBE', { id: sub.id });
    }
  }

  function subscribeGroup(groupId: string, onEvent: LocationEventHandler): () => void {
    let sub = subscriptionsByGroup.get(groupId);
    if (!sub) {
      sub = {
        id: `loc-sub-${++subSeq}`,
        destination: groupLocationTopic(groupId),
        handlers: new Set(),
      };
      subscriptionsByGroup.set(groupId, sub);
      groupBySubscriptionId.set(sub.id, groupId);
      if (connected) {
        sendSubscribe(sub);
      }
    }
    sub.handlers.add(onEvent);

    return () => {
      const current = subscriptionsByGroup.get(groupId);
      if (!current) {
        return;
      }
      current.handlers.delete(onEvent);
      if (current.handlers.size === 0) {
        unsubscribeGroup(groupId);
      }
    };
  }

  function disconnect(): void {
    intentionalDisconnect = true;
    clearReconnectTimer();
    generation += 1;

    if (socket && socket.readyState === WebSocket.OPEN && connected) {
      sendFrame('DISCONNECT');
    }
    if (socket) {
      try {
        socket.close();
      } catch {
        // Ignore close errors during cleanup.
      }
    }

    const wasConnected = connected;
    connected = false;
    socket = null;
    buffer = '';
    subscriptionsByGroup.clear();
    groupBySubscriptionId.clear();
    if (connectPromise) {
      settleConnectError('WebSocket disconnected by client.');
    }
    if (wasConnected) {
      options.onConnectionChange?.(false);
    }
  }

  return {
    connect: openConnection,
    subscribeGroup,
    unsubscribeGroup,
    disconnect,
    isConnected: () => connected,
  };
}
