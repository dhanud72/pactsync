import { formatPersonaReminder, updateLocalTaskFields, sendLocalChatMessage, clonePeerState } from './syncEngine';
import type {
  NotificationPersona,
  PeerDatabaseState,
  SyncEvent,
  TaskRow,
  TaskStatus,
} from './types';

export type SimpleListBucket = 'overdue' | 'today' | 'upcoming' | 'completed';

export interface LocalNotificationCard {
  id: string;
  workspaceId: string;
  taskId: string;
  taskTitle: string;
  kind: 'deadline_24h' | 'deadline_2h' | 'stagnation_48h' | 'overdue';
  title: string;
  body: string;
  persona: NotificationPersona;
  createdAtMs: number;
}

export function isTaskOverdue(task: TaskRow, nowMs: number): boolean {
  if (task.status === 'done') return false;
  if (task.isOverdueFlagged) return true;
  if (task.dueAtMs == null) return false;
  return task.dueAtMs < nowMs;
}

export function isTaskStagnant(task: TaskRow, nowMs: number): boolean {
  if (task.status !== 'todo') return false;
  const elapsed = nowMs - task.updatedAtMs;
  return elapsed >= 48 * 60 * 60 * 1000;
}

export function simpleListBucketFor(task: TaskRow, nowMs: number): SimpleListBucket {
  if (task.status === 'done') return 'completed';
  if (isTaskOverdue(task, nowMs)) return 'overdue';

  if (task.dueAtMs != null) {
    const now = new Date(nowMs);
    const endOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59,
      999,
    ).getTime();
    if (task.dueAtMs <= endOfToday) {
      return 'today';
    }
  }
  return 'upcoming';
}

export function groupTasksForSimpleList(
  tasks: TaskRow[],
  nowMs: number,
): Record<SimpleListBucket, TaskRow[]> {
  const buckets: Record<SimpleListBucket, TaskRow[]> = {
    overdue: [],
    today: [],
    upcoming: [],
    completed: [],
  };

  for (const t of tasks) {
    buckets[simpleListBucketFor(t, nowMs)].push(t);
  }
  return buckets;
}

export function groupTasksForKanban(tasks: TaskRow[]): Record<TaskStatus, TaskRow[]> {
  const columns: Record<TaskStatus, TaskRow[]> = {
    backlog: [],
    todo: [],
    doing: [],
    stuck: [],
    done: [],
  };
  for (const t of tasks) {
    columns[t.status].push(t);
  }
  return columns;
}

/**
 * Evaluates a peer's local SQLite task state for:
 * 1) 24h / 2h deadline reminders (with interactive Start Now / Mark Done / I'm Stuck actions)
 * 2) >48h stagnation in `To Do`
 * 3) Public Overdue Flag + system accountability message in Workspace Chat
 */
export function evaluateLocalAccountability(
  peer: PeerDatabaseState,
  workspaceId: string,
  nowMs: number,
): {
  nextState: PeerDatabaseState;
  alerts: LocalNotificationCard[];
  emittedEvents: SyncEvent[];
} {
  let current = clonePeerState(peer);
  const workspace = current.workspaces.find((w) => w.id === workspaceId);
  if (!workspace) {
    return { nextState: current, alerts: [], emittedEvents: [] };
  }

  const persona = workspace.notificationPersona;
  const alerts: LocalNotificationCard[] = [];
  const emittedEvents: SyncEvent[] = [];

  const wsTasks = current.tasks.filter((t) => t.workspaceId === workspaceId);

  for (const task of wsTasks) {
    if (task.status === 'done') continue;

    // 1. Public Overdue Flag
    if (task.dueAtMs != null && task.dueAtMs < nowMs) {
      if (!task.isOverdueFlagged) {
        const flagRes = updateLocalTaskFields(current, {
          workspaceId,
          taskId: task.id,
          isOverdueFlagged: true,
          nowMs,
        });
        current = flagRes.nextState;
        emittedEvents.push(flagRes.event);

        const chatRes = sendLocalChatMessage(current, {
          workspaceId,
          taskId: null,
          messageType: 'system_accountability',
          body: `Overdue Alert: "${task.title}" passed its deadline without completion.`,
          nowMs: nowMs + 1,
        });
        current = chatRes.nextState;
        emittedEvents.push(chatRes.event);
      }

      alerts.push({
        id: `notif-overdue-${task.id}`,
        workspaceId,
        taskId: task.id,
        taskTitle: task.title,
        kind: 'overdue',
        title: `${workspace.name} · Overdue`,
        body: `"${task.title}" missed its deadline and was flagged in chat.`,
        persona,
        createdAtMs: nowMs,
      });
      continue;
    }

    // 2. Upcoming 2h or 24h deadline window
    if (task.dueAtMs != null) {
      const hoursLeft = (task.dueAtMs - nowMs) / (60 * 60 * 1000);
      if (hoursLeft > 0 && hoursLeft <= 2) {
        alerts.push({
          id: `notif-2h-${task.id}`,
          workspaceId,
          taskId: task.id,
          taskTitle: task.title,
          kind: 'deadline_2h',
          title: `${workspace.name} · Due Soon`,
          body: formatPersonaReminder(persona, task.title, 'deadline', 2),
          persona,
          createdAtMs: nowMs,
        });
      } else if (hoursLeft > 2 && hoursLeft <= 24) {
        alerts.push({
          id: `notif-24h-${task.id}`,
          workspaceId,
          taskId: task.id,
          taskTitle: task.title,
          kind: 'deadline_24h',
          title: `${workspace.name} · 24h Reminder`,
          body: formatPersonaReminder(persona, task.title, 'deadline', 24),
          persona,
          createdAtMs: nowMs,
        });
      }
    }

    // 3. Stagnation Alert (>48h in To Do)
    if (isTaskStagnant(task, nowMs)) {
      alerts.push({
        id: `notif-stagnant-${task.id}`,
        workspaceId,
        taskId: task.id,
        taskTitle: task.title,
        kind: 'stagnation_48h',
        title: `${workspace.name} · Stagnation Check`,
        body: formatPersonaReminder(persona, task.title, 'stagnation'),
        persona,
        createdAtMs: nowMs,
      });
    }
  }

  return { nextState: current, alerts, emittedEvents };
}
