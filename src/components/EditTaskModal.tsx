import React, { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { taskRequiresOwnership } from '../sync/syncEngine';
import type { MemberRow, TaskRow, TaskStatus } from '../sync/types';

interface EditTaskModalProps {
  task: TaskRow;
  members: MemberRow[];
  onClose: () => void;
  onSave: (updates: {
    title: string;
    description: string;
    status: TaskStatus;
    assigneeId: string | null;
    dueAtMs: number | null;
  }) => void;
  onDelete: () => void;
}

function toDatetimeLocalValue(ms: number | null): string {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

const STAGES: { id: TaskStatus; label: string }[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To Do' },
  { id: 'doing', label: 'Doing' },
  { id: 'stuck', label: 'Stuck' },
  { id: 'done', label: 'Done' },
];

export const EditTaskModal: React.FC<EditTaskModalProps> = ({
  task,
  members,
  onClose,
  onSave,
  onDelete,
}) => {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [assigneeId, setAssigneeId] = useState<string>(task.assigneeId ?? '');
  const [dueLocal, setDueLocal] = useState<string>(toDatetimeLocalValue(task.dueAtMs));
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('To-do title cannot be empty.');
      return;
    }

    const parsedDue = dueLocal ? new Date(dueLocal).getTime() : null;
    const effectiveDue = parsedDue && !Number.isNaN(parsedDue) ? parsedDue : null;
    const effectiveAssignee = assigneeId || null;

    if (taskRequiresOwnership(status) && (!effectiveAssignee || !effectiveDue)) {
      setError('To Do & Doing require both an owner and a due date.');
      return;
    }

    onSave({
      title: trimmedTitle,
      description: description.trim(),
      status,
      assigneeId: effectiveAssignee,
      dueAtMs: effectiveDue,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit to-do ${task.title}`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <h2 className="font-display text-lg font-extrabold text-slate-900">
            Edit To-Do
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit to-do"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="edit-task-title"
              className="mb-1 block text-xs font-bold text-slate-600"
            >
              Title
            </label>
            <input
              id="edit-task-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-h-[44px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          <div>
            <label
              htmlFor="edit-task-notes"
              className="mb-1 block text-xs font-bold text-slate-600"
            >
              Notes
            </label>
            <textarea
              id="edit-task-notes"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional checklist notes..."
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-task-stage"
                className="mb-1 block text-xs font-bold text-slate-600"
              >
                Stage
              </label>
              <select
                id="edit-task-stage"
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="min-h-[42px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 focus:border-sky-500 focus:outline-none"
              >
                {STAGES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-task-owner"
                className="mb-1 block text-xs font-bold text-slate-600"
              >
                Owner
              </label>
              <select
                id="edit-task-owner"
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="min-h-[42px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 focus:border-sky-500 focus:outline-none"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-task-due"
              className="mb-1 block text-xs font-bold text-slate-600"
            >
              Due date &amp; time
            </label>
            <input
              id="edit-task-due"
              type="datetime-local"
              value={dueLocal}
              onChange={(e) => setDueLocal(e.target.value)}
              className="min-h-[42px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-bold text-rose-600">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Delete to-do ${task.title}`}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-4 text-xs font-extrabold text-rose-600 hover:bg-rose-100 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-full bg-slate-100 px-4 text-xs font-bold text-slate-600 hover:bg-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[42px] rounded-full bg-sky-500 px-5 text-xs font-extrabold text-white shadow-xs hover:bg-sky-600"
              >
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
