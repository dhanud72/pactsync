import React, { useState } from 'react';
import { Calendar, X } from 'lucide-react';
import type { MemberRow, TaskRow, TaskStatus } from '../sync/types';

interface OwnershipSheetProps {
  task: TaskRow;
  targetStatus: TaskStatus;
  members: MemberRow[];
  onClose: () => void;
  onConfirm: (assigneeId: string, dueAtMs: number) => void;
}

export const OwnershipSheet: React.FC<OwnershipSheetProps> = ({
  task,
  targetStatus,
  members,
  onClose,
  onConfirm,
}) => {
  const [assigneeId, setAssigneeId] = useState<string>(
    task.assigneeId ?? members[0]?.id ?? '',
  );
  const [dueChoice, setDueChoice] = useState<'2h' | '24h' | '3d' | 'custom'>(
    task.dueAtMs ? 'custom' : '24h',
  );
  const [customDate, setCustomDate] = useState<string>(() => {
    const base = task.dueAtMs
      ? new Date(task.dueAtMs)
      : new Date(Date.now() + 24 * 60 * 60 * 1000);
    return base.toISOString().slice(0, 16);
  });

  const computeDueMs = (): number => {
    const now = Date.now();
    if (dueChoice === '2h') return now + 2 * 60 * 60 * 1000;
    if (dueChoice === '24h') return now + 24 * 60 * 60 * 1000;
    if (dueChoice === '3d') return now + 3 * 24 * 60 * 60 * 1000;
    const parsed = new Date(customDate).getTime();
    return Number.isNaN(parsed) ? now + 24 * 60 * 60 * 1000 : parsed;
  };

  const targetLabel = targetStatus === 'doing' ? 'Doing' : 'To Do';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ownership-sheet-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="font-mono text-[11px] font-bold text-sky-600">
              OWNERSHIP REQUIRED
            </div>
            <h2
              id="ownership-sheet-title"
              className="mt-0.5 font-display text-lg font-extrabold text-slate-900"
            >
              Pick Owner &amp; Deadline
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Every to-do in {targetLabel} needs 1 owner and a due time.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ownership prompt"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-sm font-bold text-slate-900">
          {task.title}
        </div>

        <div className="mt-5">
          <div className="mb-2 text-xs font-bold text-slate-600">
            Owner
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {members.map((m) => {
              const selected = assigneeId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAssigneeId(m.id)}
                  className={`flex min-h-[44px] items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-sm font-bold ring-1 ${
                    selected
                      ? 'bg-sky-50 text-sky-900 ring-2 ring-sky-500'
                      : 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white shrink-0"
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

        <div className="mt-5">
          <div className="mb-2 text-xs font-bold text-slate-600">
            Deadline
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: '2h', label: 'In 2 hours' },
                { id: '24h', label: 'Tomorrow' },
                { id: '3d', label: 'In 3 days' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDueChoice(opt.id)}
                className={`min-h-[42px] rounded-full px-2.5 py-2 text-xs font-bold ring-1 ${
                  dueChoice === opt.id
                    ? 'bg-sky-500 text-white ring-sky-500'
                    : 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-400 shrink-0" />
            <label htmlFor="custom-due-input" className="sr-only">
              Custom deadline date and time
            </label>
            <input
              id="custom-due-input"
              type="datetime-local"
              value={customDate}
              onChange={(e) => {
                setCustomDate(e.target.value);
                setDueChoice('custom');
              }}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={!assigneeId}
          onClick={() => onConfirm(assigneeId, computeDueMs())}
          className="mt-6 flex h-12 w-full items-center justify-center rounded-full bg-sky-500 text-sm font-extrabold text-white shadow-sm hover:bg-sky-600 disabled:bg-slate-200 disabled:text-slate-400"
        >
          Move to {targetLabel}
        </button>
      </div>
    </div>
  );
};
