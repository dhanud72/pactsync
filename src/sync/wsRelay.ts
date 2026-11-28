import type { SyncEvent } from './types';

export interface RelayPeerInfo {
  deviceId: string;
  memberId: string;
  displayName: string;
}

export interface RelayCallbacks {
  onRemoteEvent: (event: SyncEvent) => void;
  onPresenceChange: (peers: RelayPeerInfo[]) => void;
  onTypingChange: (senderDeviceId: string, displayName: string, isTyping: boolean) => void;
  onConnectionChange: (connected: boolean) => void;
}

/**
 * Ephemeral WebSocket packet relay client.
 * Zero central cloud database: only broadcasts & receives versioned JSON SyncEvents
 * between active browser tabs / devices joined to the same workspace room.
 */
export class WorkspaceRelayClient {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private workspaceId = '';
  private deviceId = '';
  private memberId = '';
  private displayName = '';
  private callbacks: RelayCallbacks;

  constructor(callbacks: RelayCallbacks) {
    this.callbacks = callbacks;
  }

  connect(params: {
    workspaceId: string;
    deviceId: string;
    memberId: string;
    displayName: string;
  }): void {
    if (this.disposed) return;

    const unchanged =
      this.socket &&
      this.socket.readyState <= WebSocket.OPEN &&
      this.workspaceId === params.workspaceId &&
      this.deviceId === params.deviceId &&
      this.memberId === params.memberId;

    if (unchanged) return;

    this.disconnect(false);
    this.workspaceId = params.workspaceId;
    this.deviceId = params.deviceId;
    this.memberId = params.memberId;
    this.displayName = params.displayName;

    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const query = new URLSearchParams({
      workspaceId: params.workspaceId,
      deviceId: params.deviceId,
      memberId: params.memberId,
      displayName: params.displayName,
    });
    const url = `${protocol}//${window.location.host}/ws?${query.toString()}`;

    try {
      const ws = new WebSocket(url);
      this.socket = ws;

      ws.onopen = () => {
        if (this.socket !== ws) return;
        this.callbacks.onConnectionChange(true);
      };

      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(String(evt.data)) as {
            kind?: string;
            workspaceId?: string;
            peers?: RelayPeerInfo[];
            senderDeviceId?: string;
            displayName?: string;
            isTyping?: boolean;
            event?: SyncEvent;
          };

          if (data.kind === 'presence_state' && Array.isArray(data.peers)) {
            this.callbacks.onPresenceChange(data.peers);
          } else if (data.kind === 'sync_event' && data.event) {
            this.callbacks.onRemoteEvent(data.event);
          } else if (
            data.kind === 'typing' &&
            data.senderDeviceId &&
            data.senderDeviceId !== this.deviceId
          ) {
            this.callbacks.onTypingChange(
              data.senderDeviceId,
              data.displayName ?? 'Teammate',
              Boolean(data.isTyping),
            );
          }
        } catch {
          // Ignore invalid JSON frames.
        }
      };

      ws.onclose = () => {
        if (this.socket === ws) {
          this.socket = null;
          this.callbacks.onConnectionChange(false);
          if (!this.disposed && this.workspaceId) {
            this.reconnectTimer = setTimeout(() => {
              this.connect({
                workspaceId: this.workspaceId,
                deviceId: this.deviceId,
                memberId: this.memberId,
                displayName: this.displayName,
              });
            }, 2500);
          }
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.callbacks.onConnectionChange(false);
    }
  }

  sendSyncEvent(event: SyncEvent): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.socket.send(
      JSON.stringify({
        kind: 'sync_event',
        workspaceId: event.workspaceId,
        senderDeviceId: this.deviceId,
        event,
      }),
    );
    return true;
  }

  sendTyping(isTyping: boolean): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return;
    }
    this.socket.send(
      JSON.stringify({
        kind: 'typing',
        workspaceId: this.workspaceId,
        senderDeviceId: this.deviceId,
        senderMemberId: this.memberId,
        displayName: this.displayName,
        isTyping,
      }),
    );
  }

  disconnect(clearWorkspace = true): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (clearWorkspace) {
      this.workspaceId = '';
    }
    if (this.socket) {
      const sock = this.socket;
      this.socket = null;
      sock.onclose = null;
      sock.onerror = null;
      sock.onmessage = null;
      if (sock.readyState <= WebSocket.OPEN) {
        sock.close();
      }
    }
    this.callbacks.onConnectionChange(false);
    this.callbacks.onPresenceChange([]);
  }

  dispose(): void {
    this.disposed = true;
    this.disconnect();
  }
}
