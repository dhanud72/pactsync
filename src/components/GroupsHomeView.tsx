import React, { useState } from 'react';
import {
  ChevronRight,
  Compass,
  Flame,
  Heart,
  Home,
  Link2,
  Plus,
  Rocket,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { isTaskOverdue } from '../sync/accountability';
import { computeWorkspaceGamification, getRankForLevel } from '../sync/gamification';
import type {
  BoardViewMode,
  NotificationPersona,
  PeerDatabaseState,
  WorkspaceRow,
} from '../sync/types';

interface GroupsHomeViewProps {
  peer: PeerDatabaseState;
  simulatedNowMs: number;
  onSelectGroup: (workspaceId: string) => void;
  onCreateGroup: (params: {
    name: string;
    notificationPersona: NotificationPersona;
    defaultBoardMode: BoardViewMode;
    memberNames?: string[];
  }) => void;
  onJoinGroup: (params: {
    inviteInput: string;
    groupNameFallback?: string;
  }) => void;
}

const PERSONA_LABEL: Record<NotificationPersona, string> = {
  warm_supportive: 'Sweet & Kind',
  startup_hustle: 'Coach Mode',
  savage_roast: 'Funny Roast',
};

function getGroupVisual(ws: WorkspaceRow): {
  icon: React.ComponentType<{ className?: string }>;
  badgeClass: string;
  barGradient: string;
} {
  if (ws.id === 'ws-startup') {
    return {
      icon: Rocket,
      badgeClass: 'bg-sky-100 text-sky-600 ring-1 ring-sky-200',
      barGradient: 'from-sky-500 to-cyan-400',
    };
  }
  if (ws.id === 'ws-family') {
    return {
      icon: Home,
      badgeClass: 'bg-emerald-100 text-emerald-600 ring-1 ring-emerald-200',
      barGradient: 'from-emerald-500 to-teal-400',
    };
  }
  if (ws.id === 'ws-couple') {
    return {
      icon: Heart,
      badgeClass: 'bg-rose-100 text-rose-500 ring-1 ring-rose-200',
      barGradient: 'from-rose-500 to-amber-400',
    };
  }
  if (ws.id === 'ws-trip') {
    return {
      icon: Compass,
      badgeClass: 'bg-amber-100 text-amber-600 ring-1 ring-amber-200',
      barGradient: 'from-amber-500 to-orange-400',
    };
  }
  return {
    icon: Sparkles,
    badgeClass: 'bg-indigo-100 text-indigo-600 ring-1 ring-indigo-200',
    barGradient: 'from-sky-500 to-amber-400',
  };
}

export const GroupsHomeView: React.FC<GroupsHomeViewProps> = ({
  peer,
  simulatedNowMs,
  onSelectGroup,
  onCreateGroup,
  onJoinGroup,
}) => {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMembersInput, setNewMembersInput] = useState('');
  const [newPersona, setNewPersona] =
    useState<NotificationPersona>('warm_supportive');
  const [newBoardMode, setNewBoardMode] = useState<BoardViewMode>('simple_list');
  const [inviteInput, setInviteInput] = useState('');
  const [joinNameFallback, setJoinNameFallback] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setError('Give your group a fun name.');
      return;
    }
    const memberNames = newMembersInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    onCreateGroup({
      name: newName.trim(),
      notificationPersona: newPersona,
      defaultBoardMode: newBoardMode,
      memberNames,
    });
    setNewName('');
    setNewMembersInput('');
    setError(null);
    setShowCreateModal(false);
  };

  const handleSubmitJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteInput.trim()) {
      setJoinError('Paste an invite link or group code.');
      return;
    }
    onJoinGroup({
      inviteInput: inviteInput.trim(),
      groupNameFallback: joinNameFallback.trim() || undefined,
    });
    setInviteInput('');
    setJoinNameFallback('');
    setJoinError(null);
    setShowJoinModal(false);
  };

  return (
    <div className="space-y-5">
      {/* Friendly Groups Hero Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Your Groups
          </h1>
          <p className="mt-0.5 text-sm font-medium text-slate-500">
            Pick a group to chat, map ideas, and clear quests together.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setJoinError(null);
              setShowJoinModal(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2.5 font-display text-sm font-extrabold text-slate-700 shadow-xs transition-colors hover:border-sky-300 hover:bg-sky-50 whitespace-nowrap shrink-0"
          >
            <Link2 className="h-4 w-4 text-sky-500" />
            <span>Join Group</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowCreateModal(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-sky-500 px-5 py-2.5 font-display text-sm font-extrabold text-white shadow-sm transition-transform hover:bg-sky-600 active:scale-95 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            <span>New Group</span>
          </button>
        </div>
      </div>

      {/* Group Cards Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {peer.workspaces.map((ws) => {
          const visual = getGroupVisual(ws);
          const Icon = visual.icon;
          const members = peer.members.filter((m) => m.workspaceId === ws.id);
          const gamification = computeWorkspaceGamification(peer, ws.id);
          const rank = getRankForLevel(gamification.levelInfo.level);
          const overdueCount = peer.tasks.filter(
            (t) => t.workspaceId === ws.id && isTaskOverdue(t, simulatedNowMs),
          ).length;

          const latestChat = peer.chatMessages
            .filter((m) => m.workspaceId === ws.id && !m.taskId)
            .slice(-1)[0];
          const latestSender = latestChat
            ? members.find((m) => m.id === latestChat.senderId)?.displayName.split(' ')[0] ??
              'Squad'
            : null;

          return (
            <button
              key={ws.id}
              type="button"
              onClick={() => onSelectGroup(ws.id)}
              data-testid={`group-card-${ws.id}`}
              className="system-panel group flex flex-col justify-between rounded-3xl p-5 text-left transition-all hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md active:scale-[0.99]"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${visual.badgeClass}`}
                    >
                      <Icon className="h-6 w-6" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="truncate font-display text-lg font-extrabold text-slate-900 group-hover:text-sky-600">
                        {ws.name}
                      </h2>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-semibold text-slate-500">
                        <span>{PERSONA_LABEL[ws.notificationPersona]}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5 text-slate-400" />
                          {members.length} players
                        </span>
                        {overdueCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-bold text-rose-600">
                              {overdueCount} late
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-xl bg-amber-50 ring-1 ring-amber-200">
                    <span className="font-mono text-[8px] font-bold leading-none text-amber-600">
                      RANK
                    </span>
                    <span className="font-display text-sm font-extrabold leading-tight text-amber-600">
                      {rank.tier}
                    </span>
                  </div>
                </div>

                {/* Latest Chat Snippet */}
                <p className="mt-3.5 truncate rounded-2xl bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-600 ring-1 ring-slate-200/70">
                  {latestChat
                    ? `${latestSender}: ${latestChat.body}`
                    : 'No messages yet — say hi to your squad!'}
                </p>
              </div>

              {/* XP & Quests Progress Footer */}
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="font-display text-slate-800">
                    LV.{gamification.levelInfo.level} · {gamification.levelInfo.title}
                  </span>
                  <span className="font-mono text-sky-600 tabular-nums">
                    {gamification.squadXp}/{gamification.levelInfo.nextLevelXp} XP
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${visual.barGradient} transition-all duration-500`}
                    style={{ width: `${gamification.levelInfo.progressPct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between pt-0.5 text-xs font-bold">
                  <span className="inline-flex items-center gap-1 text-amber-600 tabular-nums">
                    <Flame className="h-3.5 w-3.5" />
                    <span>
                      {gamification.completedCount}/{gamification.totalTasks} quests cleared
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-sky-600 group-hover:translate-x-0.5 transition-transform">
                    <span>Open</span>
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Create New Group Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create a new group"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:rounded-3xl">
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-extrabold text-slate-900">
                Create a New Group
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close new group modal"
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitCreate} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="new-group-name"
                  className="mb-1.5 block text-xs font-bold text-slate-600"
                >
                  Group name
                </label>
                <input
                  id="new-group-name"
                  autoFocus
                  type="text"
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    setError(null);
                  }}
                  placeholder="e.g., Weekend Hoops or Europe Trip"
                  className="min-h-[44px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="new-group-members"
                  className="mb-1.5 block text-xs font-bold text-slate-600"
                >
                  Add teammates (optional, comma-separated)
                </label>
                <input
                  id="new-group-members"
                  type="text"
                  value={newMembersInput}
                  onChange={(e) => setNewMembersInput(e.target.value)}
                  placeholder="e.g., Sam, Jordan, Alex"
                  className="min-h-[42px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div>
                <div className="mb-1.5 text-xs font-bold text-slate-600">
                  Pick group Vibe
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'warm_supportive', label: 'Sweet & Kind' },
                      { id: 'startup_hustle', label: 'Coach Mode' },
                      { id: 'savage_roast', label: 'Funny Roast' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewPersona(opt.id)}
                      className={`min-h-[40px] rounded-2xl px-2.5 py-2 text-xs font-bold transition-colors ${
                        newPersona === opt.id
                          ? 'bg-sky-500 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-bold text-slate-600">
                  Default To-Do style
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewBoardMode('simple_list')}
                    className={`min-h-[40px] rounded-2xl px-3 py-2 text-xs font-bold ${
                      newBoardMode === 'simple_list'
                        ? 'bg-sky-500 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Simple List
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewBoardMode('kanban')}
                    className={`min-h-[40px] rounded-2xl px-3 py-2 text-xs font-bold ${
                      newBoardMode === 'kanban'
                        ? 'bg-sky-500 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Kanban Board
                  </button>
                </div>
              </div>

              {error && (
                <p role="alert" className="text-xs font-bold text-rose-600">
                  {error}
                </p>
              )}

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="min-h-[44px] flex-1 rounded-full bg-slate-100 text-sm font-bold text-slate-600 hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] flex-1 rounded-full bg-sky-500 text-sm font-extrabold text-white shadow-sm hover:bg-sky-600"
                >
                  Create Group
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Join Group Modal */}
      {showJoinModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Join a group by invite code"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:rounded-3xl">
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-extrabold text-slate-900">
                Join a Group
              </h2>
              <button
                type="button"
                onClick={() => setShowJoinModal(false)}
                aria-label="Close join group modal"
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitJoin} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="join-invite-input"
                  className="mb-1.5 block text-xs font-bold text-slate-600"
                >
                  Invite link or group code
                </label>
                <input
                  id="join-invite-input"
                  autoFocus
                  type="text"
                  value={inviteInput}
                  onChange={(e) => {
                    setInviteInput(e.target.value);
                    setJoinError(null);
                  }}
                  placeholder="pactsync://join/beach-2026"
                  className="min-h-[44px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="join-group-name-fallback"
                  className="mb-1.5 block text-xs font-bold text-slate-600"
                >
                  Group nickname (optional)
                </label>
                <input
                  id="join-group-name-fallback"
                  type="text"
                  value={joinNameFallback}
                  onChange={(e) => setJoinNameFallback(e.target.value)}
                  placeholder="e.g., Beach House Crew"
                  className="min-h-[42px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              {joinError && (
                <p role="alert" className="text-xs font-bold text-rose-600">
                  {joinError}
                </p>
              )}

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowJoinModal(false)}
                  className="min-h-[44px] flex-1 rounded-full bg-slate-100 text-sm font-bold text-slate-600 hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] flex-1 rounded-full bg-sky-500 text-sm font-extrabold text-white shadow-sm hover:bg-sky-600"
                >
                  Join Group
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
