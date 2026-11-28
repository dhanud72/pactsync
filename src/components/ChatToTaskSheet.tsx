import React, { useState } from 'react';
import { CalendarClock, CheckCircle2, User, X } from 'lucide-react';
import type { ChatMessageRow, MemberRow, TaskStatus } from '../sync/types';

interface ChatToTaskSheetProps {
  message: ChatMessageRow;
  members: MemberRow[];
  onClose: () => void;
  onConfirm: (params: {
    title: string;
    status: TaskStatus;
    assigneeId: string | null;
    dueAtMs: number | null;
  }) => void;
}

function detectAssigneeFromMessage(
  message: ChatMessageRow,
  members: MemberRow[],
): string {
  const lower = message.body.toLowerCase();
  for (const m of members) {
    const first = m.displayName.split(' ')[0].toLowerCase();
    if (lower.includes(`@${first}`) || lower.includes(m.displayName.toLowerCase())) {
      return m.id;
    }
  }
  return members.some((m) => m.id === message.senderId)
    ? message.senderId
    : members[0]?.id ?? '';
}

function toDatetimeLocalValue(ms: number): string {
  const dt = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export const ChatToTaskSheet: React.FC<ChatToTaskSheetProps> = ({
  message,
  members,
  onClose,
  onConfirm,
}) => {
  const cleanDefault = message.body
    .replace(/^@\w+\s*/i, '')
    .trim()
    .slice(0, 120);

  const [title, setTitle] = useState(cleanDefault || message.body.slice(0, 120));
  const [targetStatus, setTargetStatus] = useState<'todo' | 'backlog'>('todo');
  const [assigneeId, setAssigneeId] = useState<string>(() =>
    detectAssigneeFromMessage(message, members),
  );
  const [dueLocal, setDueLocal] = useState<string>(() =>
    toDatetimeLocalValue(Date.now() + 24 * 60 * 60 * 1000),
  );
  const [error, setError] = useState<string | null>(null);

  const applyPresetHours = (hours: number) => {
    setDueLocal(toDatetimeLocalValue(Date.now() + hours * 60 * 60 * 1000));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Write the to-do title first.');
      return;
    }

    if (targetStatus === 'todo') {
      if (!assigneeId) {
        setError('Pick 1 player to own this to-do.');
        return;
      }
      const parsedDue = new Date(dueLocal).getTime();
      if (!Number.isFinite(parsedDue) || parsedDue <= 0) {
        setError('Pick a deadline date and time.');
        return;
      }
      onConfirm({
        title: trimmed,
        status: 'todo',
        assigneeId,
        dueAtMs: parsedDue,
      });
      return;
    }

    onConfirm({
      title: trimmed,
      status: 'backlog',
      assigneeId: assigneeId || null,
      dueAtMs: dueLocal ? new Date(dueLocal).getTime() : null,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Turn message into a to-do"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] font-bold text-sky-600">
              NEW TO-DO · +20 XP
            </div>
            <h2 className="mt-0.5 font-display text-lg font-extrabold text-slate-900">
              Turn Message into To-Do
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Assign a player and deadline to lock it in.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Make To-Do sheet"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="chat-task-title"
              className="mb-1.5 block text-xs font-bold text-slate-600"
            >
              To-do title
            </label>
            <input
              id="chat-task-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setError(null);
              }}
              className="min-h-[44px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex gap-1.5 rounded-full border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTargetStatus('todo')}
              className={`min-h-[38px] flex-1 rounded-full text-xs font-bold ${
                targetStatus === 'todo'
                  ? 'bg-sky-500 text-white shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              Active To-Do
            </button>
            <button
              type="button"
              onClick={() => setTargetStatus('backlog')}
              className={`min-h-[38px] flex-1 rounded-full text-xs font-bold ${
                targetStatus === 'backlog'
                  ? 'bg-sky-500 text-white shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              Save to Backlog
            </button>
          </div>

          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <User className="h-3.5 w-3.5 text-sky-500" />
              <span>Assign player</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {members.map((m) => {
                const selected = assigneeId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setAssigneeId(m.id);
                      setError(null);
                    }}
                    className={`flex min-h-[44px] items-center gap-2 rounded-2xl px-3 py-2 text-left text-xs font-bold ring-1 ${
                      selected
                        ? 'bg-sky-50 text-sky-900 ring-2 ring-sky-500'
                        : 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                      style={{ backgroundColor: m.avatarColorHex }}
                    >
                      {m.displayName[0]}
                    </span>
                    <span className="truncate">{m.displayName.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <CalendarClock className="h-3.5 w-3.5 text-sky-500" />
              <span>Deadline</span>
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyPresetHours(4)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-400"
              >
                In 4h
              </button>
              <button
                type="button"
                onClick={() => applyPresetHours(24)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-400"
              >
                Tomorrow
              </button>
              <button
                type="button"
                onClick={() => applyPresetHours(48)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-400"
              >
                In 2 days
              </button>
            </div>
            <input
              aria-label="Task due date and time"
              type="datetime-local"
              value={dueLocal}
              onChange={(e) => {
                setDueLocal(e.target.value);
                setError(null);
              }}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-bold text-rose-600">
              {error}
            </p>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] flex-1 rounded-full bg-slate-100 px-4 text-sm font-bold text-slate-600 hover:bg-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-full bg-sky-500 px-4 text-sm font-extrabold text-white shadow-sm hover:bg-sky-600"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Save To-Do</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
