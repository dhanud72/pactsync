import React from 'react';
import { BellRing, Check, Flame, Heart, Rocket, ShieldAlert } from 'lucide-react';
import type { LocalNotificationCard } from '../sync/accountability';
import {
  formatPersonaReminder,
  updateLocalTaskFields,
  updateWorkspacePersona,
} from '../sync/syncEngine';
import type {
  NotificationPersona,
  PeerDatabaseState,
  SyncEvent,
  TaskStatus,
} from '../sync/types';

interface NudgesTabProps {
  peer: PeerDatabaseState;
  workspaceId: string;
  persona: NotificationPersona;
  localAlerts: LocalNotificationCard[];
  simulatedOffsetHours: number;
  browserNotificationsEnabled: boolean;
  onToggleBrowserNotifications: () => void;
  onRunCheck: (extraHours?: number) => void;
  onMutate: (nextState: PeerDatabaseState, event: SyncEvent) => void;
  onDismissAlert: (alertId: string) => void;
}

const PERSONAS: {
  id: NotificationPersona;
  title: string;
  tagline: string;
  sampleTitle: string;
  sampleKind: 'deadline' | 'stagnation';
  selectedFrame: string;
  iconBg: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'warm_supportive',
    title: 'Sweet & Kind',
    tagline: 'Cozy reminders for family & couples.',
    sampleTitle: 'Book plumber',
    sampleKind: 'deadline',
    selectedFrame: 'border-2 border-emerald-500 bg-emerald-50/70',
    iconBg: 'bg-emerald-100 text-emerald-600',
    icon: Heart,
  },
  {
    id: 'startup_hustle',
    title: 'Coach Mode',
    tagline: 'Sharp pings to keep quests moving.',
    sampleTitle: 'Validate pricing',
    sampleKind: 'stagnation',
    selectedFrame: 'border-2 border-sky-500 bg-sky-50/80',
    iconBg: 'bg-sky-100 text-sky-600',
    icon: Rocket,
  },
  {
    id: 'savage_roast',
    title: 'Funny Roast',
    tagline: 'Playful roasts for close friends.',
    sampleTitle: 'Split cabin deposit',
    sampleKind: 'stagnation',
    selectedFrame: 'border-2 border-amber-500 bg-amber-50/80',
    iconBg: 'bg-amber-100 text-amber-600',
    icon: Flame,
  },
];

export const NudgesTab: React.FC<NudgesTabProps> = ({
  peer,
  workspaceId,
  persona,
  localAlerts,
  simulatedOffsetHours,
  browserNotificationsEnabled,
  onToggleBrowserNotifications,
  onRunCheck,
  onMutate,
  onDismissAlert,
}) => {
  const handleSelectPersona = (nextPersona: NotificationPersona) => {
    const res = updateWorkspacePersona(peer, workspaceId, nextPersona);
    onMutate(res.nextState, res.event);
  };

  const handleLockScreenAction = (
    alert: LocalNotificationCard,
    targetStatus: TaskStatus,
  ) => {
    const res = updateLocalTaskFields(peer, {
      workspaceId,
      taskId: alert.taskId,
      status: targetStatus,
      isOverdueFlagged: targetStatus === 'done' ? false : undefined,
    });
    onMutate(res.nextState, res.event);
    onDismissAlert(alert.id);
  };

  return (
    <div className="system-panel space-y-5 rounded-3xl p-4 sm:p-5">
      {/* Vibe Voice Preview Cards */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-900">
              Vibe &amp; Auto-Nudges
            </h2>
            <p className="text-xs font-medium text-slate-500">
              Your group picks the tone so nobody has to sound like a nagging boss.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleBrowserNotifications}
              aria-pressed={browserNotificationsEnabled}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-bold transition-colors ${
                browserNotificationsEnabled
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {browserNotificationsEnabled ? 'Device Alerts On' : 'Enable Device Alerts'}
            </button>
            <button
              type="button"
              onClick={() => onRunCheck(50)}
              className="shrink-0 whitespace-nowrap rounded-full bg-sky-500 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition-colors hover:bg-sky-600"
            >
              Scan alerts
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {PERSONAS.map((item) => {
            const Icon = item.icon;
            const selected = persona === item.id;
            const sampleQuote = formatPersonaReminder(
              item.id,
              item.sampleTitle,
              item.sampleKind,
              2,
            );

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPersona(item.id)}
                aria-pressed={selected}
                className={`flex flex-col justify-between rounded-2xl p-4 text-left transition-all active:scale-[0.99] ${
                  selected
                    ? item.selectedFrame
                    : 'border border-slate-200 bg-slate-50/60 hover:border-sky-300 hover:bg-white'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-xl ${item.iconBg}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    {selected && (
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-sky-500 text-white">
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2.5 font-display text-sm font-extrabold text-slate-900">
                    {item.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">{item.tagline}</p>
                </div>

                <div className="mt-3 rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs italic text-slate-700">
                  &ldquo;{sampleQuote}&rdquo;
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Alerts */}
      <div className="space-y-2.5 border-t border-slate-200 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-extrabold text-slate-900">
            Active Alerts
            {simulatedOffsetHours > 0 && (
              <span className="ml-1.5 whitespace-nowrap font-mono text-xs font-bold text-amber-600">
                (+{simulatedOffsetHours}h)
              </span>
            )}
          </h3>
        </div>

        {localAlerts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center">
            <BellRing className="mx-auto h-6 w-6 text-sky-500/70" />
            <p className="mt-1.5 font-display text-sm font-bold text-slate-800">
              All clear right now
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Tap &ldquo;Scan alerts&rdquo; to preview upcoming deadline or 48h reminders.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {localAlerts.map((alert) => {
              const isOverdue = alert.kind === 'overdue';
              return (
                <div
                  key={alert.id}
                  data-testid={`notif-card-${alert.taskId}`}
                  className={`rounded-2xl border p-4 ${
                    isOverdue
                      ? 'border-rose-200 bg-rose-50/70'
                      : 'border-sky-200 bg-sky-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-bold ${
                        isOverdue ? 'text-rose-600' : 'text-sky-700'
                      }`}
                    >
                      {isOverdue ? (
                        <ShieldAlert className="h-4 w-4" />
                      ) : (
                        <BellRing className="h-4 w-4" />
                      )}
                      <span>{alert.title}</span>
                    </span>
                  </div>

                  <p className="mt-2 text-sm font-medium text-slate-800">
                    {alert.body}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleLockScreenAction(alert, 'doing')}
                      className="min-h-[36px] rounded-full bg-sky-500 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-sky-600"
                    >
                      Start Now
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLockScreenAction(alert, 'done')}
                      className="min-h-[36px] rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-600"
                    >
                      Done! (+50 XP)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLockScreenAction(alert, 'stuck')}
                      className="min-h-[36px] rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                    >
                      Need Help
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
