import test from 'node:test';
import assert from 'node:assert/strict';
import {
  archiveLocalStickyNote,
  castLocalVote,
  createInitialPeers,
  createLocalStickyNote,
  updateLocalTaskFields,
} from './syncEngine.ts';
import {
  computeLevelInfo,
  computePlayerAttributes,
  computeWorkspaceGamification,
  getRankForLevel,
  XP_REWARDS,
} from './gamification.ts';

test('computeLevelInfo advances levels and computes bounded progress percentage', () => {
  const lv1 = computeLevelInfo(60);
  assert.equal(lv1.level, 1);
  assert.equal(lv1.title, 'Rookie Crew');
  assert.equal(lv1.progressPct, 50);

  const lv2 = computeLevelInfo(120);
  assert.equal(lv2.level, 2);
  assert.equal(lv2.title, 'Spark Squad');
  assert.equal(lv2.progressPct, 0);
});

test('computeWorkspaceGamification reacts deterministically to real tasks, notes, and votes', () => {
  const { peerA } = createInitialPeers();
  const baseStats = computeWorkspaceGamification(peerA, 'ws-startup');

  const noteRes = createLocalStickyNote(peerA, {
    workspaceId: 'ws-startup',
    content: 'Add instant streak celebration',
    colorHex: '#FEF3C7',
    posX: 100,
    posY: 120,
  });

  const voteRes = castLocalVote(noteRes.nextState, {
    workspaceId: 'ws-startup',
    stickyNoteId: 'note-1',
    sessionId: 'sess-1',
  });

  const doneRes = updateLocalTaskFields(voteRes.nextState, {
    workspaceId: 'ws-startup',
    taskId: 'task-1',
    status: 'done',
  });

  const nextStats = computeWorkspaceGamification(doneRes.nextState, 'ws-startup');

  assert.equal(
    nextStats.squadXp,
    baseStats.squadXp +
      XP_REWARDS.STICKY_NOTE +
      XP_REWARDS.DOT_VOTE +
      XP_REWARDS.TASK_COMPLETED,
  );
  assert.equal(nextStats.completedCount, baseStats.completedCount + 1);
  assert.ok(nextStats.leaderboard.length >= 2);
  assert.ok(nextStats.streakDays >= 1);
  assert.equal(nextStats.weeklyGoal.completed, nextStats.completedCount);
  assert.equal(nextStats.badges.length, 6);
  assert.equal(
    nextStats.badges.find((b) => b.id === 'quest_clearer')?.unlocked,
    true,
  );

  // Archiving a sticky note excludes it from XP calculations
  const archived = archiveLocalStickyNote(doneRes.nextState, {
    workspaceId: 'ws-startup',
    noteId: noteRes.event.entityId,
  });
  const afterArchiveStats = computeWorkspaceGamification(archived.nextState, 'ws-startup');
  assert.equal(afterArchiveStats.squadXp, nextStats.squadXp - XP_REWARDS.STICKY_NOTE);
});

test('getRankForLevel and computePlayerAttributes map progression deterministically', () => {
  assert.equal(getRankForLevel(1).tier, 'E');
  assert.equal(getRankForLevel(3).tier, 'C');
  assert.equal(getRankForLevel(6).tier, 'S');

  const { peerA } = createInitialPeers();
  const before = computePlayerAttributes(peerA, 'ws-startup', peerA.memberId);
  const afterTask = updateLocalTaskFields(peerA, {
    workspaceId: 'ws-startup',
    taskId: 'task-1',
    status: 'done',
  });
  const after = computePlayerAttributes(afterTask.nextState, 'ws-startup', peerA.memberId);

  assert.ok(after.execution > before.execution);
  assert.ok(after.momentum > before.momentum);
  assert.ok(after.execution <= 100 && after.creativity >= 12);
});
