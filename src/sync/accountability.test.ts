import test from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluateLocalAccountability,
  groupTasksForKanban,
  groupTasksForSimpleList,
  isTaskStagnant,
} from './accountability';
import { createInitialPeers, createLocalTask } from './syncEngine';

test('Simple List groups tasks into Overdue, Today, Upcoming, and Completed', () => {
  const baseNow = new Date(2026, 10, 18, 9, 0, 0).getTime();
  const { peerA } = createInitialPeers(baseNow);

  const overdueTask = createLocalTask(peerA, {
    workspaceId: 'ws-startup',
    title: 'Overdue deliverable',
    status: 'todo',
    assigneeId: 'mem-maya',
    dueAtMs: baseNow - 60 * 60 * 1000,
    nowMs: baseNow,
  });

  const todayTask = createLocalTask(overdueTask.nextState, {
    workspaceId: 'ws-startup',
    title: 'Today deliverable',
    status: 'doing',
    assigneeId: 'mem-liam',
    dueAtMs: baseNow + 2 * 60 * 60 * 1000,
    nowMs: baseNow + 1,
  });

  const doneTask = createLocalTask(todayTask.nextState, {
    workspaceId: 'ws-startup',
    title: 'Completed item',
    status: 'done',
    assigneeId: 'mem-maya',
    dueAtMs: baseNow - 5000,
    nowMs: baseNow + 2,
  });

  const wsTasks = doneTask.nextState.tasks.filter(
    (t) => t.workspaceId === 'ws-startup',
  );
  const grouped = groupTasksForSimpleList(wsTasks, baseNow);

  assert.ok(grouped.overdue.some((t) => t.title === 'Overdue deliverable'));
  assert.ok(grouped.today.some((t) => t.title === 'Today deliverable'));
  assert.ok(grouped.completed.some((t) => t.title === 'Completed item'));

  const kanban = groupTasksForKanban(wsTasks);
  assert.ok(kanban.backlog.length >= 1);
  assert.ok(kanban.doing.some((t) => t.title === 'Today deliverable'));
});

test('Local accountability evaluator flags overdue tasks, posts chat alert, and detects 48h stagnation', () => {
  const baseNow = 1795020000000;
  const { peerA } = createInitialPeers(baseNow);

  // Advance clock by 50 hours: task-1 (due at +18h) is now overdue; add a stagnant todo task due in +72h
  const withStagnant = createLocalTask(peerA, {
    workspaceId: 'ws-startup',
    title: 'Stagnant pricing deck',
    status: 'todo',
    assigneeId: 'mem-maya',
    dueAtMs: baseNow + 72 * 60 * 60 * 1000,
    nowMs: baseNow,
  }).nextState;

  const fiftyHoursLater = baseNow + 50 * 60 * 60 * 1000;
  const stagnantTask = withStagnant.tasks.find(
    (t) => t.title === 'Stagnant pricing deck',
  )!;
  assert.equal(isTaskStagnant(stagnantTask, fiftyHoursLater), true);

  const result = evaluateLocalAccountability(
    withStagnant,
    'ws-startup',
    fiftyHoursLater,
  );

  // task-1 became overdue & posted a system accountability message to chat
  const task1 = result.nextState.tasks.find((t) => t.id === 'task-1')!;
  assert.equal(task1.isOverdueFlagged, true);
  assert.ok(
    result.nextState.chatMessages.some(
      (m) =>
        m.messageType === 'system_accountability' &&
        m.body.includes('Validate B2B pricing tiers'),
    ),
  );

  // Both overdue alert and 48h stagnation alert were generated locally
  assert.ok(result.alerts.some((a) => a.kind === 'overdue'));
  assert.ok(result.alerts.some((a) => a.kind === 'stagnation_48h'));
});
