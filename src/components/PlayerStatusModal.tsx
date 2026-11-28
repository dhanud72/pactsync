import React from 'react';
import { Award, CheckCircle2, Flame, Lock, Shield, Sparkles, Target, Trophy, Users, X, Zap } from 'lucide-react';
import {
  getRankForLevel,
  type PlayerAttributes,
  type WorkspaceGamificationStats,
} from '../sync/gamification';

interface PlayerStatusModalProps {
  workspaceName: string;
  activeMemberName: string;
  gamification: WorkspaceGamificationStats;
  attributes: PlayerAttributes;
  onClose: () => void;
}

export const PlayerStatusModal: React.FC<PlayerStatusModalProps> = ({
  workspaceName,
  activeMemberName,
  gamification,
  attributes,
  onClose,
}) => {
  const rank = getRankForLevel(gamification.levelInfo.level);
  const xpToNext = Math.max(
    0,
    gamification.levelInfo.nextLevelXp - gamification.levelInfo.currentXp,
  );

  const statBars = [
    { label: 'Creativity (Ideas)', value: attributes.creativity, bar: 'bg-amber-400', icon: Sparkles },
    { label: 'Execution (To-Do)', value: attributes.execution, bar: 'bg-emerald-500', icon: Shield },
    { label: 'Teamwork (Chat)', value: attributes.teamwork, bar: 'bg-sky-500', icon: Users },
    { label: 'Momentum (Speed)', value: attributes.momentum, bar: 'bg-rose-500', icon: Zap },
  ];

  const unlockedBadges = gamification.badges.filter((b) => b.unlocked).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Player status and party leaderboard"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="font-mono text-[11px] font-bold tracking-wider text-sky-600">
              PLAYER STATUS · {workspaceName.toUpperCase()}
            </div>
            <h2 className="mt-1 font-display text-xl font-extrabold text-slate-900">
              {activeMemberName} · {gamification.levelInfo.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player status"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Rank & XP Core */}
        <div className="mt-4 flex items-center gap-4 rounded-2xl border border-sky-100 bg-sky-50/70 p-4">
          <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 shadow-xs">
            <span className="font-mono text-[10px] font-bold text-amber-600">
              RANK
            </span>
            <span className="font-display text-2xl font-extrabold leading-none text-amber-600">
              {rank.tier}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display text-sm font-extrabold text-slate-900">
                Level {gamification.levelInfo.level}
              </span>
              <span className="font-mono text-xs font-bold text-sky-600 tabular-nums">
                {gamification.squadXp} / {gamification.levelInfo.nextLevelXp} XP
              </span>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white ring-1 ring-sky-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-amber-400 transition-all duration-500"
                style={{ width: `${gamification.levelInfo.progressPct}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
              <span>{xpToNext} XP to next level</span>
              <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                <Flame className="h-3.5 w-3.5" />
                {gamification.streakDays}d streak
              </span>
            </div>
          </div>
        </div>

        {/* Weekly Group Goal */}
        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="inline-flex items-center gap-1.5 text-emerald-800">
              <Target className="h-4 w-4 text-emerald-600" />
              <span>Weekly Group Goal</span>
            </span>
            <span className="font-mono text-emerald-700 tabular-nums">
              {gamification.weeklyGoal.completed} / {gamification.weeklyGoal.target} quests ({gamification.weeklyGoal.progressPct}%)
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white ring-1 ring-emerald-200/70">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${gamification.weeklyGoal.progressPct}%` }}
            />
          </div>
        </div>

        {/* RPG Player Stats */}
        <div className="mt-4 space-y-2.5">
          <div className="font-mono text-[11px] font-bold tracking-wider text-slate-500">
            ATTRIBUTES
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {statBars.map((stat) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.label}
                  className="rounded-2xl border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span className="inline-flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5 text-sky-500" />
                      <span>{stat.label}</span>
                    </span>
                    <span className="font-mono text-sky-600 tabular-nums">
                      {stat.value}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${stat.bar} transition-all duration-500`}
                      style={{ width: `${stat.value}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Badges Collection */}
        <div className="mt-5 space-y-2.5">
          <div className="flex items-center justify-between font-mono text-[11px] font-bold tracking-wider text-slate-500">
            <span>SQUAD BADGES</span>
            <span>
              {unlockedBadges}/{gamification.badges.length} UNLOCKED
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {gamification.badges.map((badge) => (
              <div
                key={badge.id}
                className={`rounded-2xl border p-2.5 text-left ${
                  badge.unlocked
                    ? 'border-amber-200 bg-amber-50/70 text-slate-900'
                    : 'border-slate-200 bg-slate-50 text-slate-400'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-display text-xs font-extrabold">
                    {badge.title}
                  </span>
                  {badge.unlocked ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  ) : (
                    <Lock className="h-3 w-3 shrink-0 text-slate-400" />
                  )}
                </div>
                <p className="mt-1 text-[11px] leading-snug opacity-85">
                  {badge.description}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Squad Leaderboard */}
        <div className="mt-5 space-y-2.5">
          <div className="flex items-center justify-between font-mono text-[11px] font-bold tracking-wider text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Trophy className="h-3.5 w-3.5 text-amber-500" />
              <span>PARTY LEADERBOARD</span>
            </span>
            <span>LOCAL XP</span>
          </div>

          <div className="space-y-2">
            {gamification.leaderboard.map((player, idx) => (
              <div
                key={player.memberId}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="font-mono text-xs font-bold text-amber-600">
                    #{idx + 1}
                  </span>
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{ backgroundColor: player.avatarColorHex }}
                  >
                    {player.displayName[0]}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-slate-900">
                      {player.displayName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {player.completedTasks} cleared · {player.ideasDropped} ideas
                    </div>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1 font-mono text-xs font-bold text-amber-600 tabular-nums shrink-0">
                  <Award className="h-3.5 w-3.5" />
                  <span>{player.xp} XP</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
