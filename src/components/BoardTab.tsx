import React, { useState } from 'react';
import {
  Bell,
  Check,
  Columns3,
  ListChecks,
  MessageCircle,
  Pencil,
  Plus,
  StickyNote,
} from 'lucide-react';
import {
  groupTasksForKanban,
  groupTasksForSimpleList,
  isTaskOverdue,
  isTaskStagnant,
  type SimpleListBucket,
} from '../sync/accountability';
import { XP_REWARDS } from '../sync/gamification';
import {
  createLocalTask,
  deleteLocalTask,
  formatPersonaReminder,
  sendLocalChatMessage,
  taskRequiresOwnership,
  updateLocalTaskFields,
} from '../sync/syncEngine';
import type {
  BoardViewMode,
  MemberRow,
  NotificationPersona,
  PeerDatabaseState,
  SyncEvent,
  TaskRow,
  TaskStatus,
} from '../sync/types';
import { EditTaskModal } from './EditTaskModal';
import { OwnershipSheet } from './OwnershipSheet';
import { TaskCommentsDrawer } from './TaskCommentsDrawer';

interface BoardTabProps {
  peer: PeerDatabaseState;
  workspaceId: string;
  defaultMode: BoardViewMode;
  persona: NotificationPersona;
  simulatedNowMs: number;
  onMutate: (nextState: PeerDatabaseState, event: SyncEvent) => void;
}

const BUCKET_META: { id: SimpleListBucket; label: string }[] = [
  { id: 'overdue', label: 'Late' },
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'completed', label: 'Done' },
];

const KANBAN_COLUMNS: { id: TaskStatus; label: string; laneBorder: string }[] = [
  { id: 'backlog', label: 'Backlog', laneBorder: 'border-slate-200 bg-slate-100/80' },
  { id: 'todo', label: 'To Do', laneBorder: 'border-amber-200 bg-amber-50/75' },
  { id: 'doing', label: 'Doing', laneBorder: 'border-sky-200 bg-sky-50/75' },
  { id: 'stuck', label: 'Stuck', laneBorder: 'border-rose-200 bg-rose-50/75' },
  { id: 'done', label: 'Done', laneBorder: 'border-emerald-200 bg-emerald-50/75' },
];

export const BoardTab: React.FC<BoardTabProps> = ({
  peer,
  workspaceId,
  defaultMode,
  persona,
  simulatedNowMs,
  onMutate,
}) => {
  const [overrideMode, setOverrideMode] = useState<BoardViewMode | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [pendingOwnership, setPendingOwnership] = useState<{
    task: TaskRow;
    targetStatus: TaskStatus;
  } | null>(null);
  const [commentTaskId, setCommentTaskId] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const viewMode = overrideMode ?? defaultMode;
  const tasks = peer.tasks.filter((t) => t.workspaceId === workspaceId);
  const members = peer.members.filter((m) => m.workspaceId === workspaceId);
  const activeCommentTask = commentTaskId
    ? tasks.find((t) => t.id === commentTaskId) ?? null
    : null;
  const activeEditTask = editingTaskId
    ? tasks.find((t) => t.id === editingTaskId) ?? null
    : null;

  const getCommentCount = (taskId: string) =>
    peer.chatMessages.filter(
      (m) => m.workspaceId === workspaceId && m.taskId === taskId,
    ).length;

  const getMember = (id: string | null): MemberRow | undefined =>
    id ? members.find((m) => m.id === id) : undefined;

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2400);
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    const res = createLocalTask(peer, {
      workspaceId,
      title: newTaskTitle,
      status: 'backlog',
      nowMs: simulatedNowMs,
    });
    setNewTaskTitle('');
    onMutate(res.nextState, res.event);
    showToast('Added to Backlog');
  };

  const requestStatusChange = (task: TaskRow, targetStatus: TaskStatus) => {
    if (task.status === targetStatus) return;

    if (
      taskRequiresOwnership(targetStatus) &&
      (!task.assigneeId || !task.dueAtMs)
    ) {
      setPendingOwnership({ task, targetStatus });
      return;
    }

    const res = updateLocalTaskFields(peer, {
      workspaceId,
      taskId: task.id,
      status: targetStatus,
      isOverdueFlagged: targetStatus === 'done' ? false : task.isOverdueFlagged,
      nowMs: simulatedNowMs,
    });
    onMutate(res.nextState, res.event);
  };

  const handleToggleDone = (task: TaskRow) => {
    const nextStatus: TaskStatus = task.status === 'done' ? 'todo' : 'done';
    requestStatusChange(task, nextStatus);
  };

  const handleNudge = (task: TaskRow) => {
    const owner = getMember(task.assigneeId);
    const ownerName = owner?.displayName ?? 'Squad';
    const reminder = formatPersonaReminder(persona, task.title, 'deadline', 2);

    const res = sendLocalChatMessage(peer, {
      workspaceId,
      taskId: task.id,
      messageType: 'nudge',
      body: `Nudge for ${ownerName}: ${reminder}`,
      nowMs: simulatedNowMs,
    });
    onMutate(res.nextState, res.event);
    showToast(`Nudged ${ownerName.split(' ')[0]}`);
  };

  const handleConfirmOwnership = (assigneeId: string, dueAtMs: number) => {
    if (!pendingOwnership) return;
    const { task, targetStatus } = pendingOwnership;
    const res = updateLocalTaskFields(peer, {
      workspaceId,
      taskId: task.id,
      status: targetStatus,
      assigneeId,
      dueAtMs,
      nowMs: simulatedNowMs,
    });
    setPendingOwnership(null);
    onMutate(res.nextState, res.event);
    showToast(
      `Assigned to ${getMember(assigneeId)?.displayName.split(' ')[0] ?? 'Player'}`,
    );
  };

  const listBuckets = groupTasksForSimpleList(tasks, simulatedNowMs);
  const kanbanCols = groupTasksForKanban(tasks);

  return (
    <div className="space-y-4">
      {/* Add To-Do + List/Board Switch */}
      <div className="system-panel flex flex-col gap-3 rounded-3xl p-3.5 sm:flex-row sm:items-center">
        <form onSubmit={handleAddTask} className="flex flex-1 items-center gap-2">
          <label htmlFor="quick-add-task" className="sr-only">
            Add a new to-do
          </label>
          <input
            id="quick-add-task"
            type="text"
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="New to-do (+20 XP)..."
            className="min-h-[44px] min-w-0 flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          />
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-sky-500 px-4 py-2 font-display text-sm font-extrabold text-white shadow-xs transition-transform hover:bg-sky-600 active:scale-95 whitespace-nowrap shrink-0 sm:px-5"
          >
            <Plus className="h-4 w-4" />
            <span>Add</span>
          </button>
        </form>

        <div
          role="group"
          aria-label="Board view mode"
          className="inline-flex self-start rounded-full border border-slate-200 bg-slate-100 p-1 sm:self-auto"
        >
          <button
            type="button"
            onClick={() => setOverrideMode('simple_list')}
            aria-pressed={viewMode === 'simple_list'}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              viewMode === 'simple_list'
                ? 'bg-sky-500 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" />
            <span>List</span>
          </button>
          <button
            type="button"
            onClick={() => setOverrideMode('kanban')}
            aria-pressed={viewMode === 'kanban'}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              viewMode === 'kanban'
                ? 'bg-sky-500 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Columns3 className="h-3.5 w-3.5" />
            <span>Board</span>
          </button>
        </div>
      </div>

      {toastMsg && (
        <div
          role="status"
          className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-bold text-sky-700"
        >
          {toastMsg}
        </div>
      )}

      {/* View 1: Simple List */}
      {viewMode === 'simple_list' && (
        <div className="space-y-5">
          {BUCKET_META.map((bucket) => {
            const bucketTasks = listBuckets[bucket.id];
            if (bucketTasks.length === 0) return null;
            const isOverdueGroup = bucket.id === 'overdue';

            return (
              <div key={bucket.id} className="space-y-2.5">
                <div className="flex items-baseline justify-between px-2">
                  <h2
                    className={`font-display text-sm font-extrabold ${
                      isOverdueGroup ? 'text-rose-600' : 'text-slate-800'
                    }`}
                  >
                    {bucket.label}
                  </h2>
                  <span className="font-mono text-xs font-bold text-slate-500 tabular-nums">
                    {bucketTasks.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {bucketTasks.map((task) => (
                    <TaskTile
                      key={task.id}
                      task={task}
                      owner={getMember(task.assigneeId)}
                      commentCount={getCommentCount(task.id)}
                      simulatedNowMs={simulatedNowMs}
                      onToggleDone={() => handleToggleDone(task)}
                      onNudge={() => handleNudge(task)}
                      onOpenComments={() => setCommentTaskId(task.id)}
                      onEdit={() => setEditingTaskId(task.id)}
                      onChangeStatus={(s) => requestStatusChange(task, s)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* View 2: Kanban Board */}
      {viewMode === 'kanban' && (
        <div
          data-testid="kanban-board-scroll"
          className="flex gap-3 overflow-x-auto pb-4"
        >
          {KANBAN_COLUMNS.map((col) => {
            const colTasks = kanbanCols[col.id];
            return (
              <div
                key={col.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (!draggedTaskId) return;
                  const found = tasks.find((t) => t.id === draggedTaskId);
                  setDraggedTaskId(null);
                  if (found) requestStatusChange(found, col.id);
                }}
                className={`flex w-64 shrink-0 flex-col rounded-3xl border p-3 xl:min-w-0 xl:flex-1 ${col.laneBorder}`}
              >
                <div className="mb-3 flex items-center justify-between px-1.5">
                  <h2 className="font-display text-sm font-extrabold text-slate-900">
                    {col.label}
                  </h2>
                  <span className="font-mono text-xs font-bold text-slate-500 tabular-nums">
                    {colTasks.length}
                  </span>
                </div>

                <div className="flex-1 space-y-2.5">
                  {colTasks.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-3 py-8 text-center text-xs font-medium text-slate-400">
                      Empty lane
                    </div>
                  ) : (
                    colTasks.map((task) => (
                      <div
                        key={task.id}
                        draggable
                        onDragStart={() => setDraggedTaskId(task.id)}
                        onDragEnd={() => setDraggedTaskId(null)}
                        className="cursor-grab active:cursor-grabbing"
                      >
                        <TaskTile
                          task={task}
                          owner={getMember(task.assigneeId)}
                          commentCount={getCommentCount(task.id)}
                          simulatedNowMs={simulatedNowMs}
                          compact
                          onToggleDone={() => handleToggleDone(task)}
                          onNudge={() => handleNudge(task)}
                          onOpenComments={() => setCommentTaskId(task.id)}
                          onEdit={() => setEditingTaskId(task.id)}
                          onChangeStatus={(s) => requestStatusChange(task, s)}
                        />
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pendingOwnership && (
        <OwnershipSheet
          task={pendingOwnership.task}
          targetStatus={pendingOwnership.targetStatus}
          members={members}
          onClose={() => setPendingOwnership(null)}
          onConfirm={handleConfirmOwnership}
        />
      )}

      {activeCommentTask && (
        <TaskCommentsDrawer
          task={activeCommentTask}
          peer={peer}
          workspaceId={workspaceId}
          members={members}
          simulatedNowMs={simulatedNowMs}
          onClose={() => setCommentTaskId(null)}
          onMutate={onMutate}
        />
      )}

      {activeEditTask && (
        <EditTaskModal
          task={activeEditTask}
          members={members}
          onClose={() => setEditingTaskId(null)}
          onSave={(updates) => {
            const res = updateLocalTaskFields(peer, {
              workspaceId,
              taskId: activeEditTask.id,
              title: updates.title,
              description: updates.description,
              status: updates.status,
              assigneeId: updates.assigneeId,
              dueAtMs: updates.dueAtMs,
              isOverdueFlagged:
                updates.status === 'done' ? false : activeEditTask.isOverdueFlagged,
              nowMs: simulatedNowMs,
            });
            setEditingTaskId(null);
            onMutate(res.nextState, res.event);
            showToast('To-do updated');
          }}
          onDelete={() => {
            const res = deleteLocalTask(peer, {
              workspaceId,
              taskId: activeEditTask.id,
              nowMs: simulatedNowMs,
            });
            setEditingTaskId(null);
            onMutate(res.nextState, res.event);
            showToast('To-do deleted');
          }}
        />
      )}
    </div>
  );
};

interface TaskTileProps {
  task: TaskRow;
  owner?: MemberRow;
  commentCount: number;
  simulatedNowMs: number;
  compact?: boolean;
  onToggleDone: () => void;
  onNudge: () => void;
  onOpenComments: () => void;
  onEdit: () => void;
  onChangeStatus: (status: TaskStatus) => void;
}

const TaskTile: React.FC<TaskTileProps> = ({
  task,
  owner,
  commentCount,
  simulatedNowMs,
  compact = false,
  onToggleDone,
  onNudge,
  onOpenComments,
  onEdit,
  onChangeStatus,
}) => {
  const isDone = task.status === 'done';
  const overdue = isTaskOverdue(task, simulatedNowMs);
  const stagnant = isTaskStagnant(task, simulatedNowMs);

  const dueStr = task.dueAtMs
    ? new Date(task.dueAtMs).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Anytime';

  return (
    <div
      className={`rounded-3xl border p-4 shadow-xs transition-colors ${
        overdue
          ? 'border-rose-200 bg-rose-50/70'
          : isDone
            ? 'border-emerald-200 bg-emerald-50/60'
            : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onToggleDone}
          aria-label={isDone ? `Mark "${task.title}" incomplete` : `Mark "${task.title}" done`}
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-transform active:scale-90 ${
            isDone
              ? 'border-emerald-500 bg-emerald-500 text-white'
              : 'border-slate-300 bg-slate-50 text-transparent hover:border-sky-500'
          }`}
        >
          <Check className="h-4 w-4 stroke-[3]" />
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onEdit}
            className={`text-left font-display text-sm font-extrabold leading-snug hover:text-sky-600 ${
              isDone ? 'text-slate-400 line-through' : 'text-slate-900'
            }`}
          >
            {task.title}
          </button>

          {task.description && (
            <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
              {task.description}
            </p>
          )}

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <span
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                style={{ backgroundColor: owner?.avatarColorHex ?? '#94A3B8' }}
              >
                {owner ? owner.displayName[0] : '?'}
              </span>
              <span>{owner ? owner.displayName.split(' ')[0] : 'Unassigned'}</span>
            </span>

            <span aria-hidden="true" className="text-slate-300">·</span>

            <span
              className={`font-mono text-[11px] tabular-nums ${
                compact ? 'break-words' : 'whitespace-nowrap'
              } ${
                overdue ? 'font-bold text-rose-600' : 'text-slate-500'
              }`}
            >
              {overdue ? `Late (${dueStr})` : dueStr}
            </span>

            {!isDone && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-mono text-[11px] font-bold text-amber-600 tabular-nums">
                  +{XP_REWARDS.TASK_COMPLETED} XP
                </span>
              </>
            )}

            {stagnant && !overdue && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-semibold text-amber-600">Idle 2d</span>
              </>
            )}

            {task.sourceNoteId && (
              <StickyNote
                aria-label="From ideas"
                className="h-3.5 w-3.5 text-sky-500"
              />
            )}
          </div>
        </div>

        {!compact && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit to-do ${task.title}`}
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-600"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenComments}
              aria-label={`Comments for ${task.title}`}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-sky-300 hover:bg-sky-50 whitespace-nowrap"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span className="font-mono tabular-nums">{commentCount}</span>
            </button>
            <button
              type="button"
              disabled={isDone}
              onClick={onNudge}
              aria-label={`Nudge owner for ${task.title}`}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-700 hover:bg-amber-100 disabled:opacity-40 whitespace-nowrap"
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Nudge</span>
            </button>
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
        <select
          aria-label={`Stage for ${task.title}`}
          value={task.status}
          onChange={(e) => onChangeStatus(e.target.value as TaskStatus)}
          className={`min-w-0 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-bold text-slate-700 focus:border-sky-500 focus:outline-none ${
            compact ? 'w-full' : 'max-w-[130px] flex-1'
          }`}
        >
          {KANBAN_COLUMNS.map((col) => (
            <option key={col.id} value={col.id}>
              {col.label}
            </option>
          ))}
        </select>

        {compact && (
          <div className="flex w-full items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onEdit}
                aria-label={`Edit to-do ${task.title}`}
                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={onOpenComments}
                aria-label={`Comments for ${task.title}`}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700 hover:border-sky-300"
              >
                <MessageCircle className="h-3 w-3" />
                <span className="font-mono tabular-nums">{commentCount}</span>
              </button>
            </div>
            <button
              type="button"
              disabled={isDone}
              onClick={onNudge}
              aria-label={`Nudge owner for ${task.title}`}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-extrabold text-amber-700 hover:bg-amber-100 disabled:opacity-40 whitespace-nowrap"
            >
              <Bell className="h-3 w-3" />
              <span>Nudge</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
