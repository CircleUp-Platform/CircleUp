import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createLocationStompClient,
  groupLocationTopic,
  serializeStompFrame,
} from '../websocket/locationStompClient';
import type { LocationBroadcastEvent } from '../types/location';

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly url: string;
  readonly sentFrames: string[] = [];
  readyState = MockWebSocket.CONNECTING;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    this.sentFrames.push(data);
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({} as CloseEvent);
  }

  emitOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.({} as Event);
  }

  emitMessage(data: string): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

describe('locationStompClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('connects without JWT in URL and sends Authorization Bearer in STOMP CONNECT frame', async () => {
    const sockets: MockWebSocket[] = [];
    const client = createLocationStompClient({
      url: 'ws://localhost:5173/api/location/ws',
      getAccessToken: () => 'jwt-token-abc',
      webSocketFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws as unknown as WebSocket;
      },
    });

    const connectPromise = client.connect();
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe('ws://localhost:5173/api/location/ws');
    expect(sockets[0].url).not.toContain('jwt-token-abc');

    sockets[0].emitOpen();
    expect(sockets[0].sentFrames[0]).toContain('CONNECT\n');
    expect(sockets[0].sentFrames[0]).toContain('accept-version:1.2\n');
    expect(sockets[0].sentFrames[0]).toContain('Authorization:Bearer jwt-token-abc\n');

    sockets[0].emitMessage(serializeStompFrame('CONNECTED', { version: '1.2' }));
    await expect(connectPromise).resolves.toBeUndefined();
    expect(client.isConnected()).toBe(true);
    client.disconnect();
  });

  it('subscribes once per group, ignores heartbeats, and delivers parsed LOCATION_UPDATED events', async () => {
    const sockets: MockWebSocket[] = [];
    const client = createLocationStompClient({
      url: 'ws://localhost:5173/api/location/ws',
      getAccessToken: () => 'jwt-token-abc',
      webSocketFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws as unknown as WebSocket;
      },
    });

    const connectPromise = client.connect();
    sockets[0].emitOpen();
    sockets[0].emitMessage(serializeStompFrame('CONNECTED', { version: '1.2' }));
    await connectPromise;

    const handlerA = vi.fn();
    const handlerB = vi.fn();
    const unsubA = client.subscribeGroup('group-1', handlerA);
    const unsubB = client.subscribeGroup('group-1', handlerB);

    const subscribeFrames = sockets[0].sentFrames.filter((f) => f.startsWith('SUBSCRIBE\n'));
    expect(subscribeFrames).toHaveLength(1);
    expect(subscribeFrames[0]).toContain(`destination:${groupLocationTopic('group-1')}\n`);

    const subId = /id:([^\n]+)/.exec(subscribeFrames[0])?.[1] ?? '';
    const sampleEvent: LocationBroadcastEvent = {
      eventType: 'LOCATION_UPDATED',
      groupId: 'group-1',
      userId: 'user-1',
      latitude: 12.9716,
      longitude: 77.5946,
      accuracyMeters: 10,
      timestamp: '2026-12-27T10:00:00Z',
      expiresAt: '2026-12-27T11:00:00Z',
    };

    // Heartbeat newline followed by MESSAGE frame
    sockets[0].emitMessage('\n');
    sockets[0].emitMessage(
      serializeStompFrame(
        'MESSAGE',
        { subscription: subId, destination: groupLocationTopic('group-1') },
        JSON.stringify(sampleEvent),
      ),
    );

    expect(handlerA).toHaveBeenCalledWith(sampleEvent);
    expect(handlerB).toHaveBeenCalledWith(sampleEvent);

    // Removing one handler keeps subscription active; removing last sends UNSUBSCRIBE
    unsubA();
    expect(sockets[0].sentFrames.some((f) => f.startsWith('UNSUBSCRIBE\n'))).toBe(false);
    unsubB();
    expect(sockets[0].sentFrames.some((f) => f.startsWith('UNSUBSCRIBE\n'))).toBe(true);
    client.disconnect();
  });

  it('forwards ERROR frames and reports malformed MESSAGE payloads safely', async () => {
    const sockets: MockWebSocket[] = [];
    const onError = vi.fn();
    const client = createLocationStompClient({
      url: 'ws://localhost:5173/api/location/ws',
      getAccessToken: () => 'jwt-token-abc',
      onError,
      webSocketFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws as unknown as WebSocket;
      },
    });

    const connectPromise = client.connect();
    sockets[0].emitOpen();
    sockets[0].emitMessage(serializeStompFrame('ERROR', { message: 'Token revoked' }));
    await expect(connectPromise).rejects.toThrow('Token revoked');
    expect(onError).toHaveBeenCalledWith('Token revoked');

    // Connected client receiving malformed JSON payload
    const reconnect = client.connect();
    sockets[1].emitOpen();
    sockets[1].emitMessage(serializeStompFrame('CONNECTED', { version: '1.2' }));
    await reconnect;

    const handler = vi.fn();
    client.subscribeGroup('group-2', handler);
    const subFrame = sockets[1].sentFrames.find((f) => f.startsWith('SUBSCRIBE\n')) ?? '';
    const subId = /id:([^\n]+)/.exec(subFrame)?.[1] ?? '';

    sockets[1].emitMessage(
      serializeStompFrame(
        'MESSAGE',
        { subscription: subId, destination: groupLocationTopic('group-2') },
        '{not-valid-json',
      ),
    );
    expect(handler).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith('Received malformed location event payload.');
    client.disconnect();
  });

  it('re-reads the latest token on reconnect and re-subscribes active groups', async () => {
    const sockets: MockWebSocket[] = [];
    let currentToken = 'token-v1';
    const client = createLocationStompClient({
      url: 'ws://localhost:5173/api/location/ws',
      reconnectDelayMs: 500,
      getAccessToken: () => currentToken,
      webSocketFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws as unknown as WebSocket;
      },
    });

    const connectPromise = client.connect();
    sockets[0].emitOpen();
    sockets[0].emitMessage(serializeStompFrame('CONNECTED', { version: '1.2' }));
    await connectPromise;
    client.subscribeGroup('group-1', vi.fn());

    // Simulate unexpected drop after token rotation
    currentToken = 'token-v2';
    sockets[0].close();
    expect(client.isConnected()).toBe(false);

    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    sockets[1].emitOpen();
    expect(sockets[1].sentFrames[0]).toContain('Authorization:Bearer token-v2\n');

    sockets[1].emitMessage(serializeStompFrame('CONNECTED', { version: '1.2' }));
    expect(sockets[1].sentFrames.some((f) => f.startsWith('SUBSCRIBE\n'))).toBe(true);
    client.disconnect();
  });

  it('rejects connect when no access token is present and sends DISCONNECT on cleanup', async () => {
    const onError = vi.fn();
    const unauthClient = createLocationStompClient({
      url: 'ws://localhost:5173/api/location/ws',
      getAccessToken: () => null,
      onError,
    });
    await expect(unauthClient.connect()).rejects.toThrow();
    expect(onError).toHaveBeenCalled();

    const sockets: MockWebSocket[] = [];
    const client = createLocationStompClient({
      url: 'ws://localhost:5173/api/location/ws',
      getAccessToken: () => 'jwt-token',
      reconnectDelayMs: 100,
      webSocketFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws as unknown as WebSocket;
      },
    });
    const connectPromise = client.connect();
    sockets[0].emitOpen();
    sockets[0].emitMessage(serializeStompFrame('CONNECTED', { version: '1.2' }));
    await connectPromise;

    client.subscribeGroup('group-1', vi.fn());
    client.disconnect();
    expect(sockets[0].sentFrames.some((f) => f === 'DISCONNECT\n\n\0')).toBe(true);
    expect(client.isConnected()).toBe(false);

    // No auto-reconnect after explicit disconnect
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(1);
  });
});
