import type { ConflictLogEntry, PeerDatabaseState } from '../sync/types';

export const STORAGE_KEY = 'pactsync_state_v1';

export interface PersistedAppState {
  version: 1;
  peerA: PeerDatabaseState;
  peerB: PeerDatabaseState;
  activeDeviceKey: 'A' | 'B';
  selectedWorkspaceId: string | null;
  soundEnabled: boolean;
  browserNotificationsEnabled: boolean;
  conflictLogs: ConflictLogEntry[];
}

function isValidPeerState(peer: unknown): peer is PeerDatabaseState {
  if (!peer || typeof peer !== 'object') return false;
  const p = peer as Partial<PeerDatabaseState>;
  return (
    typeof p.deviceId === 'string' &&
    typeof p.memberId === 'string' &&
    Array.isArray(p.workspaces) &&
    Array.isArray(p.members) &&
    Array.isArray(p.stickyNotes) &&
    Array.isArray(p.votes) &&
    Array.isArray(p.tasks) &&
    Array.isArray(p.chatMessages) &&
    Array.isArray(p.outbox)
  );
}

export function loadPersistedAppState(): PersistedAppState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedAppState>;
    if (
      parsed.version !== 1 ||
      !isValidPeerState(parsed.peerA) ||
      !isValidPeerState(parsed.peerB)
    ) {
      return null;
    }
    return {
      version: 1,
      peerA: parsed.peerA,
      peerB: parsed.peerB,
      activeDeviceKey: parsed.activeDeviceKey === 'B' ? 'B' : 'A',
      selectedWorkspaceId:
        typeof parsed.selectedWorkspaceId === 'string'
          ? parsed.selectedWorkspaceId
          : null,
      soundEnabled: parsed.soundEnabled !== false,
      browserNotificationsEnabled: parsed.browserNotificationsEnabled === true,
      conflictLogs: Array.isArray(parsed.conflictLogs)
        ? parsed.conflictLogs.slice(0, 30)
        : [],
    };
  } catch {
    return null;
  }
}

function stripLargeAudioData(peer: PeerDatabaseState): PeerDatabaseState {
  return {
    ...peer,
    stickyNotes: peer.stickyNotes.map((n) =>
      n.audioDataUrl && n.audioDataUrl.length > 60_000
        ? { ...n, audioDataUrl: null }
        : n,
    ),
  };
}

export function savePersistedAppState(state: Omit<PersistedAppState, 'version'>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const payload: PersistedAppState = {
    version: 1,
    ...state,
    conflictLogs: state.conflictLogs.slice(0, 30),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    try {
      const compact: PersistedAppState = {
        ...payload,
        peerA: stripLargeAudioData(payload.peerA),
        peerB: stripLargeAudioData(payload.peerB),
        conflictLogs: payload.conflictLogs.slice(0, 10),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
}

export function clearPersistedAppState(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
