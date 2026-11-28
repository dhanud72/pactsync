import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code2,
  Flame,
  Heart,
  RefreshCw,
  Rocket,
  RotateCcw,
  Smartphone,
  Sparkles,
  Swords,
  UserPlus,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AppHeader, type AppTab } from './components/AppHeader';
import { BoardTab } from './components/BoardTab';
import { ChatTab } from './components/ChatTab';
import { FlutterSourceDrawer } from './components/FlutterSourceDrawer';
import { GroupInfoModal } from './components/GroupInfoModal';
import { GroupsHomeView } from './components/GroupsHomeView';
import { IdeasTab } from './components/IdeasTab';
import { NudgesTab } from './components/NudgesTab';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlayerStatusModal } from './components/PlayerStatusModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import {
  evaluateLocalAccountability,
  isTaskOverdue,
  type LocalNotificationCard,
} from './sync/accountability';
import {
  computePlayerAttributes,
  computeWorkspaceGamification,
  getRankForLevel,
  XP_REWARDS,
} from './sync/gamification';
import {
  applyRemoteSyncEvent,
  createInitialPeers,
  createLocalWorkspace,
  joinWorkspaceByInviteCode,
  updateLocalTaskFields,
  updateWorkspacePersona,
} from './sync/syncEngine';
import type {
  BoardViewMode,
  ConflictLogEntry,
  NotificationPersona,
  PeerDatabaseState,
  SyncEvent,
} from './sync/types';
import { WorkspaceRelayClient, type RelayPeerInfo } from './sync/wsRelay';
import { playGameSound } from './utils/gameFx';
import {
  clearPersistedAppState,
  loadPersistedAppState,
  savePersistedAppState,
} from './utils/storage';
import {
  broadcastWebPushAlert,
  buildWebPushPayload,
  dispatchLocalServiceWorkerNotification,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from './utils/webPush';

function readInitialRoute(): {
  selectedWorkspaceId: string | null;
  tab: AppTab;
} {
  if (typeof window === 'undefined') {
    return { selectedWorkspaceId: null, tab: 'chat' };
  }
  const params = new URLSearchParams(window.location.search);
  const wsParam = params.get('ws');
  const tabParam = params.get('tab');
  const tab: AppTab =
    tabParam === 'ideas' || tabParam === 'board' || tabParam === 'chat'
      ? tabParam
      : 'chat';

  if (wsParam) {
    return { selectedWorkspaceId: wsParam, tab };
  }
  if (tabParam === 'ideas' || tabParam === 'board' || tabParam === 'chat') {
    return { selectedWorkspaceId: 'ws-startup', tab };
  }
  return { selectedWorkspaceId: null, tab: 'chat' };
}

const VIBE_OPTIONS: {
  id: NotificationPersona;
  label: string;
  activeClass: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'warm_supportive',
    label: 'Sweet & Kind',
    activeClass: 'bg-emerald-500 text-white shadow-xs',
    icon: Heart,
  },
  {
    id: 'startup_hustle',
    label: 'Coach Mode',
    activeClass: 'bg-sky-500 text-white shadow-xs',
    icon: Rocket,
  },
  {
    id: 'savage_roast',
    label: 'Funny Roast',
    activeClass: 'bg-amber-500 text-white shadow-xs',
    icon: Flame,
  },
];

export default function App() {
  const [persisted] = useState(() => loadPersistedAppState());
  const [initial] = useState(() => createInitialPeers(Date.now()));
  const initialRoute = readInitialRoute();
  const hasExplicitRoute =
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).has('ws') ||
      new URLSearchParams(window.location.search).has('tab'));

  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(
    hasExplicitRoute
      ? initialRoute.selectedWorkspaceId
      : persisted?.selectedWorkspaceId ?? initialRoute.selectedWorkspaceId,
  );
  const [activeTab, setActiveTab] = useState<AppTab>(initialRoute.tab);
  const [activeDeviceKey, setActiveDeviceKey] = useState<'A' | 'B'>(
    persisted?.activeDeviceKey ?? 'A',
  );
  const [peerA, setPeerA] = useState<PeerDatabaseState>(
    persisted?.peerA ?? initial.peerA,
  );
  const [peerB, setPeerB] = useState<PeerDatabaseState>(
    persisted?.peerB ?? initial.peerB,
  );
  const [conflictLogs, setConflictLogs] = useState<ConflictLogEntry[]>(
    persisted?.conflictLogs ?? [],
  );
  const [localAlerts, setLocalAlerts] = useState<LocalNotificationCard[]>([]);
  const [simulatedOffsetHours, setSimulatedOffsetHours] = useState(0);
  const [showVibeDrawer, setShowVibeDrawer] = useState(false);
  const [showMenuSheet, setShowMenuSheet] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [showGroupInfoModal, setShowGroupInfoModal] = useState(false);
  const [showFlutterCode, setShowFlutterCode] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(persisted?.soundEnabled ?? true);
  const [browserNotificationsEnabled, setBrowserNotificationsEnabled] = useState(
    persisted?.browserNotificationsEnabled ?? false,
  );
  const [xpToast, setXpToast] = useState<{ xp: number; label: string } | null>(null);
  const [levelUpBanner, setLevelUpBanner] = useState<{
    level: number;
    title: string;
    rankTier: string;
  } | null>(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [relayPeers, setRelayPeers] = useState<RelayPeerInfo[]>([]);
  const [typingByDevice, setTypingByDevice] = useState<Record<string, string>>({});

  const tabSessionIdRef = useRef<string>(
    `tab-${Math.random().toString(36).slice(2, 8)}`,
  );
  const relayRef = useRef<WorkspaceRelayClient | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const levelBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activePeer = activeDeviceKey === 'A' ? peerA : peerB;
  const currentWorkspaceId = selectedWorkspaceId ?? activePeer.workspaces[0]?.id ?? 'ws-startup';
  const workspace =
    activePeer.workspaces.find((w) => w.id === currentWorkspaceId) ??
    activePeer.workspaces[0];
  const activeMember = activePeer.members.find(
    (m) => m.workspaceId === currentWorkspaceId && m.id === activePeer.memberId,
  );

  const simulatedNowMs = Date.now() + simulatedOffsetHours * 60 * 60 * 1000;

  const pendingA = peerA.outbox.filter((o) => o.status === 'pending').length;
  const pendingB = peerB.outbox.filter((o) => o.status === 'pending').length;
  const totalPending = pendingA + pendingB;
  const bothOnline = peerA.isOnline && peerB.isOnline;

  const overdueCount = activePeer.tasks.filter(
    (t) =>
      t.workspaceId === currentWorkspaceId &&
      isTaskOverdue(t, simulatedNowMs),
  ).length;

  const gamification = useMemo(
    () => computeWorkspaceGamification(activePeer, currentWorkspaceId),
    [activePeer, currentWorkspaceId],
  );
  const playerAttributes = useMemo(
    () =>
      computePlayerAttributes(
        activePeer,
        currentWorkspaceId,
        activePeer.memberId,
      ),
    [activePeer, currentWorkspaceId, activePeer.memberId],
  );
  const rank = getRankForLevel(gamification.levelInfo.level);

  const prevLevelRef = useRef<{ wsId: string; level: number }>({
    wsId: currentWorkspaceId,
    level: gamification.levelInfo.level,
  });

  useEffect(() => {
    const prev = prevLevelRef.current;
    if (prev.wsId !== currentWorkspaceId) {
      prevLevelRef.current = {
        wsId: currentWorkspaceId,
        level: gamification.levelInfo.level,
      };
      return;
    }
    if (gamification.levelInfo.level > prev.level) {
      playGameSound('level_up', soundEnabled);
      setLevelUpBanner({
        level: gamification.levelInfo.level,
        title: gamification.levelInfo.title,
        rankTier: getRankForLevel(gamification.levelInfo.level).tier,
      });
      if (levelBannerTimerRef.current) clearTimeout(levelBannerTimerRef.current);
      levelBannerTimerRef.current = setTimeout(() => setLevelUpBanner(null), 3200);
    }
    prevLevelRef.current = {
      wsId: currentWorkspaceId,
      level: gamification.levelInfo.level,
    };
  }, [gamification.levelInfo.level, gamification.levelInfo.title, currentWorkspaceId, soundEnabled]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (levelBannerTimerRef.current) clearTimeout(levelBannerTimerRef.current);
    };
  }, []);

  useEffect(() => {
    savePersistedAppState({
      peerA,
      peerB,
      activeDeviceKey,
      selectedWorkspaceId,
      soundEnabled,
      browserNotificationsEnabled,
      conflictLogs,
    });
  }, [
    peerA,
    peerB,
    activeDeviceKey,
    selectedWorkspaceId,
    soundEnabled,
    browserNotificationsEnabled,
    conflictLogs,
  ]);

  useEffect(() => {
    const relay = new WorkspaceRelayClient({
      onConnectionChange: setWsConnected,
      onPresenceChange: setRelayPeers,
      onTypingChange: (senderDeviceId, displayName, isTyping) => {
        setTypingByDevice((prev) => {
          const next = { ...prev };
          if (isTyping) next[senderDeviceId] = displayName;
          else delete next[senderDeviceId];
          return next;
        });
      },
      onRemoteEvent: (event) => {
        setPeerA((prev) => applyRemoteSyncEvent(prev, event).nextState);
        setPeerB((prev) => applyRemoteSyncEvent(prev, event).nextState);
      },
    });
    relayRef.current = relay;
    return () => {
      relay.dispose();
      relayRef.current = null;
    };
  }, []);

  useEffect(() => {
    const relay = relayRef.current;
    if (!relay) return;

    if (!activePeer.isOnline || !selectedWorkspaceId) {
      relay.disconnect();
      return;
    }

    relay.connect({
      workspaceId: selectedWorkspaceId,
      deviceId: `${activePeer.deviceId}-${tabSessionIdRef.current}`,
      memberId: activePeer.memberId,
      displayName: activeMember?.displayName ?? activePeer.deviceLabel,
    });
  }, [
    activePeer.isOnline,
    activePeer.deviceId,
    activePeer.memberId,
    activePeer.deviceLabel,
    selectedWorkspaceId,
    activeMember?.displayName,
  ]);

  const showXpPopup = (xp: number, label: string) => {
    setXpToast({ xp, label });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setXpToast(null), 1900);
  };

  const triggerFeedback = (event: SyncEvent) => {
    if (event.eventType === 'sticky_note.created') {
      playGameSound('pop', soundEnabled);
      showXpPopup(XP_REWARDS.STICKY_NOTE, 'Idea Captured!');
    } else if (event.eventType === 'vote.cast') {
      playGameSound('vote', soundEnabled);
      showXpPopup(XP_REWARDS.DOT_VOTE, 'Power Vote!');
    } else if (event.eventType === 'task.created') {
      playGameSound('pop', soundEnabled);
      showXpPopup(XP_REWARDS.TASK_CREATED, 'To-Do Added!');
    } else if (
      event.eventType === 'task.fields_updated' &&
      event.payload.status === 'done'
    ) {
      playGameSound('quest_done', soundEnabled);
      showXpPopup(XP_REWARDS.TASK_COMPLETED, 'Quest Cleared!');
    } else if (event.eventType === 'chat_message.sent') {
      if (event.payload.messageType === 'nudge') {
        playGameSound('nudge', soundEnabled);
        showXpPopup(XP_REWARDS.NUDGE_SENT, 'Friendly Nudge!');
      } else if (event.payload.messageType === 'user') {
        playGameSound('pop', soundEnabled);
        showXpPopup(XP_REWARDS.CHAT_MESSAGE, 'Group Chat');
      }
    }
  };

  const relayMutation = (
    senderKey: 'A' | 'B',
    nextSenderState: PeerDatabaseState,
    event: SyncEvent,
  ) => {
    triggerFeedback(event);

    if (nextSenderState.isOnline) {
      relayRef.current?.sendSyncEvent(event);
      if (
        event.eventType === 'chat_message.sent' &&
        event.payload.messageType === 'nudge' &&
        typeof event.payload.body === 'string'
      ) {
        const pushPayload = buildWebPushPayload({
          title: 'Friendly Squad Nudge',
          body: event.payload.body,
          workspaceId: event.workspaceId,
          taskId:
            typeof event.payload.taskId === 'string'
              ? event.payload.taskId
              : undefined,
          tab: 'board',
        });
        void broadcastWebPushAlert(pushPayload);
      }
    }

    const canRelayNow =
      nextSenderState.isOnline && (senderKey === 'A' ? peerB.isOnline : peerA.isOnline);

    if (!canRelayNow) {
      if (senderKey === 'A') setPeerA(nextSenderState);
      else setPeerB(nextSenderState);
      return;
    }

    const ackedSender: PeerDatabaseState = {
      ...nextSenderState,
      outbox: nextSenderState.outbox.map((o) =>
        o.event.eventId === event.eventId
          ? { ...o, status: 'acked', ackedAtMs: Date.now() }
          : o,
      ),
    };

    if (senderKey === 'A') {
      const { nextState: nextB, log } = applyRemoteSyncEvent(peerB, event);
      setPeerA(ackedSender);
      setPeerB(nextB);
      setConflictLogs((logs) => [log, ...logs].slice(0, 30));
    } else {
      const { nextState: nextA, log } = applyRemoteSyncEvent(peerA, event);
      setPeerB(ackedSender);
      setPeerA(nextA);
      setConflictLogs((logs) => [log, ...logs].slice(0, 30));
    }
  };

  const handleSyncPending = () => {
    if (!bothOnline || totalPending === 0) return;

    const fromA = peerA.outbox
      .filter((o) => o.status === 'pending')
      .map((o) => o.event);
    const fromB = peerB.outbox
      .filter((o) => o.status === 'pending')
      .map((o) => o.event);

    for (const evt of [...fromA, ...fromB]) {
      relayRef.current?.sendSyncEvent(evt);
    }

    const logs: ConflictLogEntry[] = [];
    let nextB = peerB;
    for (const evt of fromA) {
      const res = applyRemoteSyncEvent(nextB, evt);
      nextB = res.nextState;
      logs.unshift(res.log);
    }

    let nextA = peerA;
    for (const evt of fromB) {
      const res = applyRemoteSyncEvent(nextA, evt);
      nextA = res.nextState;
      logs.unshift(res.log);
    }

    const now = Date.now();
    nextA = {
      ...nextA,
      outbox: nextA.outbox.map((o) =>
        o.status === 'pending' ? { ...o, status: 'acked', ackedAtMs: now } : o,
      ),
    };
    nextB = {
      ...nextB,
      outbox: nextB.outbox.map((o) =>
        o.status === 'pending' ? { ...o, status: 'acked', ackedAtMs: now } : o,
      ),
    };

    setPeerA(nextA);
    setPeerB(nextB);
    playGameSound('quest_done', soundEnabled);
    showXpPopup(25, 'Squad Synced!');
    if (logs.length > 0) {
      setConflictLogs((prev) => [...logs, ...prev].slice(0, 30));
    }
  };

  const handleToggleActiveOnline = () => {
    playGameSound('pop', soundEnabled);
    if (activeDeviceKey === 'A') {
      setPeerA((p) => ({ ...p, isOnline: !p.isOnline }));
    } else {
      setPeerB((p) => ({ ...p, isOnline: !p.isOnline }));
    }
  };

  const handleCreateGroup = (params: {
    name: string;
    notificationPersona: NotificationPersona;
    defaultBoardMode: BoardViewMode;
    memberNames?: string[];
  }) => {
    const res = createLocalWorkspace(activePeer, params);
    relayMutation(activeDeviceKey, res.nextState, res.event);
    playGameSound('quest_done', soundEnabled);
    setSelectedWorkspaceId(res.workspaceId);
    setActiveTab('chat');
    setShowVibeDrawer(false);
  };

  const handleJoinGroup = (params: {
    inviteInput: string;
    groupNameFallback?: string;
  }) => {
    const res = joinWorkspaceByInviteCode(activePeer, params);
    if (res.event) {
      relayMutation(activeDeviceKey, res.nextState, res.event);
    }
    playGameSound('quest_done', soundEnabled);
    setSelectedWorkspaceId(res.workspaceId);
    setActiveTab('chat');
    setShowVibeDrawer(false);
  };

  const handleSelectVibe = (persona: NotificationPersona) => {
    playGameSound('pop', soundEnabled);
    const res = updateWorkspacePersona(activePeer, currentWorkspaceId, persona);
    relayMutation(activeDeviceKey, res.nextState, res.event);
  };

  const dispatchBrowserNotifications = (alerts: LocalNotificationCard[]) => {
    if (!browserNotificationsEnabled || typeof window === 'undefined') {
      return;
    }
    for (const alert of alerts.slice(0, 2)) {
      const payload = buildWebPushPayload({
        title: alert.title,
        body: alert.body,
        workspaceId: alert.workspaceId,
        taskId: alert.taskId,
        tab: 'board',
      });
      void dispatchLocalServiceWorkerNotification(payload);
      if (activePeer.isOnline) {
        void broadcastWebPushAlert(payload);
      }
    }
  };

  const runAccountabilitySweep = (extraHours = 0, playAudio = true) => {
    const nextOffset = simulatedOffsetHours + extraHours;
    if (extraHours !== 0) {
      setSimulatedOffsetHours(nextOffset);
    }
    const checkNowMs = Date.now() + nextOffset * 60 * 60 * 1000;

    const result = evaluateLocalAccountability(
      activePeer,
      currentWorkspaceId,
      checkNowMs,
    );

    if (playAudio) {
      if (result.alerts.length > 0) {
        playGameSound('nudge', soundEnabled);
      } else {
        playGameSound('pop', soundEnabled);
      }
    }

    if (result.alerts.length > 0) {
      dispatchBrowserNotifications(result.alerts);
    }

    let updatedSender = result.nextState;
    if (result.emittedEvents.length > 0 && bothOnline) {
      const ackTime = Date.now();
      const logs: ConflictLogEntry[] = [];
      let receiver = activeDeviceKey === 'A' ? peerB : peerA;
      for (const evt of result.emittedEvents) {
        relayRef.current?.sendSyncEvent(evt);
        const merged = applyRemoteSyncEvent(receiver, evt);
        receiver = merged.nextState;
        logs.unshift(merged.log);
      }
      updatedSender = {
        ...updatedSender,
        outbox: updatedSender.outbox.map((o) =>
          o.status === 'pending'
            ? { ...o, status: 'acked', ackedAtMs: ackTime }
            : o,
        ),
      };
      if (activeDeviceKey === 'A') {
        setPeerA(updatedSender);
        setPeerB(receiver);
      } else {
        setPeerB(updatedSender);
        setPeerA(receiver);
      }
      setConflictLogs((prev) => [...logs, ...prev].slice(0, 30));
    } else if (result.emittedEvents.length > 0) {
      if (activeDeviceKey === 'A') setPeerA(updatedSender);
      else setPeerB(updatedSender);
    }

    setLocalAlerts(result.alerts);
  };

  const handleRunAccountabilityCheck = (extraHours = 0) => {
    runAccountabilitySweep(extraHours, true);
  };

  const handleToggleBrowserNotifications = async () => {
    if (browserNotificationsEnabled) {
      setBrowserNotificationsEnabled(false);
      await unsubscribeFromWebPush();
      return;
    }
    const result = await subscribeToWebPush({
      workspaceId: currentWorkspaceId,
      memberId: activePeer.memberId,
    });
    const enabled = result.permission === 'granted';
    setBrowserNotificationsEnabled(enabled);
    if (enabled) {
      await dispatchLocalServiceWorkerNotification(
        buildWebPushPayload({
          title: 'PactSync Alerts Active',
          body: `You'll receive quest & nudge alerts for ${workspace?.name ?? 'your squad'}.`,
          workspaceId: currentWorkspaceId,
          tab: 'board',
        }),
      );
    }
  };

  const handleResetDemoData = () => {
    clearPersistedAppState();
    const fresh = createInitialPeers(Date.now());
    setPeerA(fresh.peerA);
    setPeerB(fresh.peerB);
    setActiveDeviceKey('A');
    setSelectedWorkspaceId(null);
    setConflictLogs([]);
    setLocalAlerts([]);
    setSimulatedOffsetHours(0);
    setShowMenuSheet(false);
    setShowGroupInfoModal(false);
    setShowStatusModal(false);
    setShowVibeDrawer(false);
  };

  useEffect(() => {
    if (!selectedWorkspaceId) return;
    runAccountabilitySweep(0, false);
    const intervalId = setInterval(() => {
      runAccountabilitySweep(0, false);
    }, 30_000);
    return () => clearInterval(intervalId);
    // Re-arm quiet watcher when switching group or persona
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWorkspaceId, workspace?.notificationPersona]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data as {
        type?: string;
        action?: string;
        workspaceId?: string;
        taskId?: string | null;
        tab?: AppTab;
      } | null;
      if (!msg || msg.type !== 'PACTSYNC_NOTIF_ACTION') return;

      if (msg.workspaceId) {
        setSelectedWorkspaceId(msg.workspaceId);
      }
      if (msg.tab === 'chat' || msg.tab === 'ideas' || msg.tab === 'board') {
        setActiveTab(msg.tab);
      }
      if (
        msg.taskId &&
        msg.workspaceId &&
        (msg.action === 'start_now' || msg.action === 'mark_done')
      ) {
        const targetStatus = msg.action === 'mark_done' ? 'done' : 'doing';
        try {
          const res = updateLocalTaskFields(activePeer, {
            workspaceId: msg.workspaceId,
            taskId: msg.taskId,
            status: targetStatus,
            isOverdueFlagged: targetStatus === 'done' ? false : undefined,
          });
          relayMutation(activeDeviceKey, res.nextState, res.event);
        } catch {
          // Ignore if task no longer exists on this peer
        }
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePeer, activeDeviceKey]);

  const typingPeers = Object.values(typingByDevice);
  const inGroup = Boolean(selectedWorkspaceId);

  return (
    <div
      className={`min-h-screen bg-[#F4F7FC] text-slate-900 ${
        inGroup ? 'pb-24 md:pb-12' : 'pb-12'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(circle at 20% 0%, rgba(14, 165, 233, 0.11), transparent 45%), radial-gradient(circle at 85% 0%, rgba(251, 191, 36, 0.09), transparent 40%)',
      }}
    >
      <AppHeader
        inGroup={inGroup}
        onBackToGroups={() => {
          setSelectedWorkspaceId(null);
          setShowVibeDrawer(false);
          window.scrollTo({ top: 0 });
        }}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeUserName={activeMember?.displayName ?? activePeer.deviceLabel}
        activeUserColor={activeMember?.avatarColorHex ?? '#0EA5E9'}
        level={gamification.levelInfo.level}
        onOpenMenu={() => setShowMenuSheet(true)}
        overdueCount={overdueCount}
      />

      {/* Floating +XP Toast */}
      {xpToast && !levelUpBanner && (
        <div
          role="status"
          aria-live="polite"
          className="animate-xp-toast pointer-events-none fixed right-4 top-16 z-50 flex items-center gap-2 rounded-full border border-amber-300 bg-white px-4 py-2 font-display text-xs font-extrabold text-amber-600 shadow-lg"
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-500" />
          <span className="font-mono">+{xpToast.xp} XP</span>
          <span className="text-slate-900">{xpToast.label}</span>
        </div>
      )}

      {/* Bright Level-Up Celebration Banner */}
      {levelUpBanner && (
        <div
          role="status"
          aria-live="assertive"
          onClick={() => setLevelUpBanner(null)}
          className="animate-level-banner fixed bottom-20 left-1/2 z-50 w-[92%] max-w-md -translate-x-1/2 cursor-pointer rounded-3xl border-2 border-sky-400 bg-white px-5 py-3.5 text-center shadow-2xl md:bottom-8"
        >
          <div className="font-mono text-[11px] font-bold tracking-widest text-sky-600">
            LEVEL UP!
          </div>
          <div className="mt-1 font-display text-lg font-extrabold text-slate-900">
            Level {levelUpBanner.level} · {levelUpBanner.title}
          </div>
          <div className="mt-0.5 text-xs font-bold text-amber-600">
            Rank {levelUpBanner.rankTier} Unlocked — Keep the streak alive!
          </div>
        </div>
      )}

      <main className="mx-auto max-w-6xl space-y-4 px-4 pt-4 sm:px-6 sm:pt-6">
        {/* Global Offline / Pending Sync Strip (if active) */}
        {(!activePeer.isOnline || (totalPending > 0 && bothOnline)) && (
          <div className="flex flex-wrap items-center justify-end gap-3">
            {!activePeer.isOnline && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700 ring-1 ring-amber-200">
                <WifiOff className="h-3.5 w-3.5" />
                <span>Offline · saved locally</span>
              </span>
            )}

            {totalPending > 0 && bothOnline && (
              <button
                type="button"
                onClick={handleSyncPending}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 shadow-xs transition-transform hover:bg-amber-300 active:scale-95 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Sync {totalPending}</span>
              </button>
            )}
          </div>
        )}

        {!inGroup ? (
          /* SCREEN 1: GROUPS LIST */
          <GroupsHomeView
            peer={activePeer}
            simulatedNowMs={simulatedNowMs}
            onSelectGroup={(wsId) => {
              playGameSound('pop', soundEnabled);
              setSelectedWorkspaceId(wsId);
              setActiveTab('chat');
              setShowVibeDrawer(false);
              window.scrollTo({ top: 0 });
            }}
            onCreateGroup={handleCreateGroup}
            onJoinGroup={handleJoinGroup}
          />
        ) : (
          /* SCREEN 2: GROUP -> VIBE (IN BETWEEN) -> CHAT / IDEAS / TO-DO */
          <>
            {/* Group Header + Level & XP Progress */}
            <div className="system-panel flex w-full flex-col gap-3 rounded-3xl px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => setShowStatusModal(true)}
                aria-label={`Open player status for ${workspace.name}`}
                className="group flex min-w-0 flex-1 items-center gap-3.5 text-left"
              >
                <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl border border-amber-200 bg-amber-50">
                  <span className="font-mono text-[9px] font-bold leading-none text-amber-600">
                    RANK
                  </span>
                  <span className="font-display text-lg font-extrabold leading-tight text-amber-600">
                    {rank.tier}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <h1 className="font-display text-lg font-extrabold text-slate-900 group-hover:text-sky-600">
                      {workspace.name}
                    </h1>
                    <span className="font-mono text-xs font-bold text-sky-600 tabular-nums">
                      LV.{gamification.levelInfo.level} · {gamification.squadXp}/
                      {gamification.levelInfo.nextLevelXp} XP
                    </span>
                  </div>

                  <div className="mt-1.5 h-2 w-full max-w-md overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-500 via-cyan-400 to-amber-400 transition-all duration-500"
                      style={{ width: `${gamification.levelInfo.progressPct}%` }}
                    />
                  </div>
                </div>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-2 text-xs sm:border-t-0 sm:pt-0">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1 font-bold text-amber-600 tabular-nums">
                    <Flame className="h-4 w-4 text-amber-500" />
                    <span>
                      {gamification.streakDays}d streak · {gamification.completedCount}/{gamification.totalTasks} quests
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowGroupInfoModal(true)}
                    aria-label={`Invite and group info for ${workspace.name}`}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-display text-xs font-extrabold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-sky-500" />
                    <span>Invite</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStatusModal(true)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-sky-50 px-3 py-1 font-display text-xs font-extrabold text-sky-700 hover:bg-sky-100 whitespace-nowrap shrink-0"
                  >
                    <Swords className="h-3.5 w-3.5" />
                    <span>Status</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* VIBE BAR IN BETWEEN GROUP AND CHAT / IDEAS / TO-DO */}
            <section
              aria-label="Group Vibe selector"
              className="system-panel flex flex-col gap-2 rounded-2xl px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center justify-between gap-2 sm:justify-start">
                <span className="font-display text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  Vibe
                </span>
                <button
                  type="button"
                  onClick={() => setShowVibeDrawer((v) => !v)}
                  aria-expanded={showVibeDrawer}
                  className={`inline-flex min-h-[32px] items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 sm:hidden ${
                    showVibeDrawer
                      ? 'border-sky-300 bg-sky-50 text-sky-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300'
                  }`}
                >
                  <BellRing className="h-3.5 w-3.5 text-sky-500" />
                  <span>
                    Alerts{localAlerts.length > 0 ? ` (${localAlerts.length})` : ''}
                  </span>
                  {showVibeDrawer ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:flex-1 sm:pl-2">
                {VIBE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = workspace.notificationPersona === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectVibe(opt.id)}
                      aria-pressed={active}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition-all active:scale-95 whitespace-nowrap shrink-0 ${
                        active
                          ? opt.activeClass
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowVibeDrawer((v) => !v)}
                aria-expanded={showVibeDrawer}
                className={`hidden min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 sm:inline-flex ${
                  showVibeDrawer
                    ? 'border-sky-300 bg-sky-50 text-sky-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50'
                }`}
              >
                <BellRing className="h-3.5 w-3.5 text-sky-500" />
                <span>
                  Alerts{localAlerts.length > 0 ? ` (${localAlerts.length})` : ''}
                </span>
                {showVibeDrawer ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </section>

            {/* Expanded Vibe Details & Auto-Reminder Alerts (toggled from Vibe bar) */}
            {showVibeDrawer && (
              <NudgesTab
                peer={activePeer}
                workspaceId={currentWorkspaceId}
                persona={workspace.notificationPersona}
                localAlerts={localAlerts}
                simulatedOffsetHours={simulatedOffsetHours}
                browserNotificationsEnabled={browserNotificationsEnabled}
                onToggleBrowserNotifications={handleToggleBrowserNotifications}
                onRunCheck={handleRunAccountabilityCheck}
                onMutate={(next, evt) => relayMutation(activeDeviceKey, next, evt)}
                onDismissAlert={(id) =>
                  setLocalAlerts((prev) => prev.filter((a) => a.id !== id))
                }
              />
            )}

            {/* 3 CORE GROUP TABS: CHAT, IDEAS, TO-DO */}
            {activeTab === 'chat' && (
              <ChatTab
                peer={activePeer}
                workspaceId={currentWorkspaceId}
                workspaceName={workspace.name}
                wsConnected={wsConnected}
                relayPeers={relayPeers}
                typingPeers={typingPeers}
                onTypingChange={(typing) => relayRef.current?.sendTyping(typing)}
                onMutate={(next, evt) => relayMutation(activeDeviceKey, next, evt)}
                onConvertedToBoard={() => setActiveTab('board')}
              />
            )}

            {activeTab === 'ideas' && (
              <IdeasTab
                peer={activePeer}
                workspaceId={currentWorkspaceId}
                onMutate={(next, evt) => relayMutation(activeDeviceKey, next, evt)}
                onPromotedToBoard={() => setActiveTab('board')}
              />
            )}

            {activeTab === 'board' && (
              <BoardTab
                peer={activePeer}
                workspaceId={currentWorkspaceId}
                defaultMode={workspace.defaultBoardMode}
                persona={workspace.notificationPersona}
                simulatedNowMs={simulatedNowMs}
                onMutate={(next, evt) => relayMutation(activeDeviceKey, next, evt)}
              />
            )}
          </>
        )}
      </main>

      {showStatusModal && (
        <PlayerStatusModal
          workspaceName={workspace.name}
          activeMemberName={activeMember?.displayName ?? activePeer.deviceLabel}
          gamification={gamification}
          attributes={playerAttributes}
          onClose={() => setShowStatusModal(false)}
        />
      )}

      {showGroupInfoModal && (
        <GroupInfoModal
          peer={activePeer}
          workspace={workspace}
          members={activePeer.members.filter((m) => m.workspaceId === workspace.id)}
          onClose={() => setShowGroupInfoModal(false)}
          onMutate={(next, evt) => relayMutation(activeDeviceKey, next, evt)}
        />
      )}

      {/* Bright Account / Party Options Sheet */}
      {showMenuSheet && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Account and app options"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="w-full max-w-sm rounded-t-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:rounded-3xl">
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-extrabold text-slate-900">
                Switch Player &amp; Options
              </h2>
              <button
                type="button"
                onClick={() => setShowMenuSheet(false)}
                aria-label="Close options"
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <div className="mb-2 text-xs font-bold text-slate-500">
                  Play as squad member
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDeviceKey('A');
                      setShowMenuSheet(false);
                    }}
                    className={`flex min-h-[44px] items-center gap-2 rounded-2xl px-3.5 py-2 text-sm font-bold ring-1 ${
                      activeDeviceKey === 'A'
                        ? 'bg-sky-500 text-white ring-sky-500'
                        : 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>Maya</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDeviceKey('B');
                      setShowMenuSheet(false);
                    }}
                    className={`flex min-h-[44px] items-center gap-2 rounded-2xl px-3.5 py-2 text-sm font-bold ring-1 ${
                      activeDeviceKey === 'B'
                        ? 'bg-sky-500 text-white ring-sky-500'
                        : 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>Liam</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <PWAInstallButton variant="menu" />

                <button
                  type="button"
                  onClick={handleToggleActiveOnline}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-100"
                >
                  <span className="inline-flex items-center gap-2.5">
                    {activePeer.isOnline ? (
                      <Wifi className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <WifiOff className="h-4 w-4 text-amber-500" />
                    )}
                    <span>Connection</span>
                  </span>
                  <span className="text-xs font-bold text-sky-600">
                    {activePeer.isOnline ? 'Online' : 'Offline Mode'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSoundEnabled((s) => !s)}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-100"
                >
                  <span className="inline-flex items-center gap-2.5">
                    {soundEnabled ? (
                      <Volume2 className="h-4 w-4 text-amber-500" />
                    ) : (
                      <VolumeX className="h-4 w-4 text-slate-400" />
                    )}
                    <span>Sound Effects</span>
                  </span>
                  <span className="text-xs font-bold text-sky-600">
                    {soundEnabled ? 'On' : 'Muted'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMenuSheet(false);
                    setShowFlutterCode(true);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-100"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Code2 className="h-4 w-4 text-sky-500" />
                    <span>Flutter App Code</span>
                  </span>
                  <span className="text-xs font-bold text-slate-500">View</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetDemoData}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-rose-50/70 px-4 py-2.5 text-sm font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <RotateCcw className="h-4 w-4 text-rose-500" />
                    <span>Reset Demo Data</span>
                  </span>
                  <span className="text-xs font-bold text-rose-600">Reset</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showFlutterCode && (
        <FlutterSourceDrawer
          onClose={() => setShowFlutterCode(false)}
          activePeer={activePeer}
          conflictLogs={conflictLogs}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
