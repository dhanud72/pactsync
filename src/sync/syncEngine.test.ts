import test from 'node:test';
import assert from 'node:assert/strict';

import {
  compareHlc,
  formatHlc,
  parseHlc,
  receiveRemoteHlc,
  tickLocalHlc,
} from './hlc';
import {
  addLocalMember,
  applyRemoteSyncEvent,
  archiveLocalStickyNote,
  castLocalVote,
  createInitialPeers,
  createLocalStickyNote,
  createLocalTask,
  createLocalWorkspace,
  deleteLocalTask,
  joinWorkspaceByInviteCode,
  moveLocalStickyNote,
  renameLocalWorkspace,
  sendLocalChatMessage,
  TaskOwnershipError,
  updateLocalTaskFields,
} from './syncEngine';

test('HLC ticks monotonically and sorts lexicographically', () => {
  const start = { wallMs: 1795020000000, counter: 0, nodeId: 'dev-a' };
  const t1 = tickLocalHlc(start, 1795020000000, 'dev-a');
  assert.equal(t1.counter, 1);
  assert.ok(formatHlc(t1) > formatHlc(start));

  const t2 = tickLocalHlc(t1, 1795020005000, 'dev-a');
  assert.equal(t2.wallMs, 1795020005000);
  assert.equal(t2.counter, 0);
  assert.equal(compareHlc(t2, t1), 1);

  const remoteAhead = parseHlc('0001795020090000:000004:dev-b');
  const merged = receiveRemoteHlc(t2, remoteAhead, 1795020005000, 'dev-a');
  assert.equal(merged.wallMs, 1795020090000);
  assert.equal(merged.counter, 5);
});

test('Strict Ownership Rule blocks moving unassigned or undated tasks to todo/doing', () => {
  const { peerA } = createInitialPeers();

  assert.throws(
    () =>
      createLocalTask(peerA, {
        workspaceId: 'ws-startup',
        title: 'Unassigned task',
        status: 'todo',
        assigneeId: null,
        dueAtMs: null,
      }),
    TaskOwnershipError,
  );

  assert.throws(
    () =>
      updateLocalTaskFields(peerA, {
        workspaceId: 'ws-startup',
        taskId: 'task-2',
        status: 'doing',
      }),
    TaskOwnershipError,
  );

  const { nextState } = updateLocalTaskFields(peerA, {
    workspaceId: 'ws-startup',
    taskId: 'task-2',
    status: 'todo',
    assigneeId: 'mem-maya',
    dueAtMs: 1795090000000,
  });
  const updated = nextState.tasks.find((t) => t.id === 'task-2');
  assert.equal(updated?.status, 'todo');
  assert.equal(updated?.assigneeId, 'mem-maya');
});

test('Field-level LWW merges concurrent edits to different fields without data loss', () => {
  const { peerA, peerB } = createInitialPeers(1795020000000);

  // Peer A edits title at t + 10s while offline
  const resA = updateLocalTaskFields(peerA, {
    workspaceId: 'ws-startup',
    taskId: 'task-1',
    title: 'Validate pricing with 8 B2B founders',
    nowMs: 1795020010000,
  });

  // Peer B edits status to 'doing' at t + 20s while offline
  const resB = updateLocalTaskFields(peerB, {
    workspaceId: 'ws-startup',
    taskId: 'task-1',
    status: 'doing',
    nowMs: 1795020020000,
  });

  // Cross-deliver both packets regardless of arrival order
  const aAfterB = applyRemoteSyncEvent(resA.nextState, resB.event, 1795020030000).nextState;
  const bAfterA = applyRemoteSyncEvent(resB.nextState, resA.event, 1795020030000).nextState;

  const taskOnA = aAfterB.tasks.find((t) => t.id === 'task-1')!;
  const taskOnB = bAfterA.tasks.find((t) => t.id === 'task-1')!;

  assert.equal(taskOnA.title, 'Validate pricing with 8 B2B founders');
  assert.equal(taskOnA.status, 'doing');
  assert.equal(taskOnB.title, taskOnA.title);
  assert.equal(taskOnB.status, taskOnA.status);
});

test('Same-field concurrent conflict resolves deterministically to higher HLC on both peers', () => {
  const { peerA, peerB } = createInitialPeers(1795020000000);

  const resA = updateLocalTaskFields(peerA, {
    workspaceId: 'ws-startup',
    taskId: 'task-1',
    status: 'stuck',
    nowMs: 1795020010000,
  });

  const resB = updateLocalTaskFields(peerB, {
    workspaceId: 'ws-startup',
    taskId: 'task-1',
    status: 'done',
    nowMs: 1795020025000, // Later HLC wins
  });

  const aAfterB = applyRemoteSyncEvent(resA.nextState, resB.event, 1795020030000);
  const bAfterA = applyRemoteSyncEvent(resB.nextState, resA.event, 1795020030000);

  assert.equal(aAfterB.log.resolution, 'lww_won');
  assert.equal(bAfterA.log.resolution, 'lww_discarded');
  assert.equal(aAfterB.nextState.tasks.find((t) => t.id === 'task-1')?.status, 'done');
  assert.equal(bAfterA.nextState.tasks.find((t) => t.id === 'task-1')?.status, 'done');
});

test('Append-only set merge deduplicates sticky notes and enforces 3-vote budget', () => {
  const { peerA, peerB } = createInitialPeers(1795020000000);

  const noteRes = createLocalStickyNote(peerA, {
    workspaceId: 'ws-startup',
    content: 'Offline voice dump idea',
    audioDurationMs: 4200,
    nowMs: 1795020010000,
  });
  assert.equal(noteRes.nextState.stickyNotes.at(-1)?.audioDurationMs, 4200);

  const syncedB1 = applyRemoteSyncEvent(peerB, noteRes.event, 1795020015000);
  const syncedB2 = applyRemoteSyncEvent(syncedB1.nextState, noteRes.event, 1795020016000);

  assert.equal(syncedB2.log.resolution, 'deduplicated');
  assert.equal(
    syncedB2.nextState.stickyNotes.filter((n) => n.id === noteRes.event.entityId).length,
    1,
  );

  // Peer A casts 3 votes (max allowed)
  let stateA = noteRes.nextState;
  for (let i = 0; i < 3; i += 1) {
    stateA = castLocalVote(stateA, {
      workspaceId: 'ws-startup',
      stickyNoteId: noteRes.event.entityId,
      sessionId: 'sess-1',
      nowMs: 1795020020000 + i,
    }).nextState;
  }

  assert.throws(() =>
    castLocalVote(stateA, {
      workspaceId: 'ws-startup',
      stickyNoteId: noteRes.event.entityId,
      sessionId: 'sess-1',
      nowMs: 1795020020010,
    }),
  );
});

test('Canvas sticky note drag moves resolve via HLC LWW across peers', () => {
  const { peerA, peerB } = createInitialPeers(1795020000000);

  const moveA = moveLocalStickyNote(peerA, {
    workspaceId: 'ws-startup',
    noteId: 'note-2',
    posX: 410,
    posY: 180,
    nowMs: 1795020010000,
  });

  const moveB = moveLocalStickyNote(peerB, {
    workspaceId: 'ws-startup',
    noteId: 'note-2',
    posX: 520,
    posY: 260,
    nowMs: 1795020030000, // Later HLC wins
  });

  const aMerged = applyRemoteSyncEvent(moveA.nextState, moveB.event, 1795020040000);
  const bMerged = applyRemoteSyncEvent(moveB.nextState, moveA.event, 1795020040000);

  assert.equal(aMerged.log.resolution, 'lww_won');
  assert.equal(bMerged.log.resolution, 'lww_discarded');
  assert.equal(aMerged.nextState.stickyNotes.find((n) => n.id === 'note-2')?.posX, 520);
  assert.equal(bMerged.nextState.stickyNotes.find((n) => n.id === 'note-2')?.posY, 260);
});

test('Chat-to-Task conversion and task comment threads sync cleanly across peers', () => {
  const { peerA, peerB } = createInitialPeers(1795020000000);

  const chatRes = sendLocalChatMessage(peerA, {
    workspaceId: 'ws-startup',
    body: '@Liam finalize seed deck slides',
    replyToMessageId: 'msg-1',
    nowMs: 1795020010000,
  });
  const msgId = chatRes.event.entityId;

  const peerBAfterChat = applyRemoteSyncEvent(peerB, chatRes.event, 1795020012000).nextState;
  assert.equal(
    peerBAfterChat.chatMessages.find((m) => m.id === msgId)?.replyToMessageId,
    'msg-1',
  );

  const taskRes = createLocalTask(peerBAfterChat, {
    workspaceId: 'ws-startup',
    title: 'Finalize seed deck slides',
    status: 'todo',
    assigneeId: 'mem-liam',
    dueAtMs: 1795090000000,
    sourceChatMessageId: msgId,
    nowMs: 1795020020000,
  });

  const peerAAfterTask = applyRemoteSyncEvent(chatRes.nextState, taskRes.event, 1795020025000).nextState;
  assert.equal(
    peerAAfterTask.chatMessages.find((m) => m.id === msgId)?.convertedTaskId,
    taskRes.event.entityId,
  );

  const commentRes = sendLocalChatMessage(peerAAfterTask, {
    workspaceId: 'ws-startup',
    taskId: taskRes.event.entityId,
    body: 'Added revenue slide draft!',
    nowMs: 1795020030000,
  });
  const peerBAfterComment = applyRemoteSyncEvent(taskRes.nextState, commentRes.event, 1795020035000).nextState;
  const thread = peerBAfterComment.chatMessages.filter((m) => m.taskId === taskRes.event.entityId);
  assert.equal(thread.length, 1);
  assert.equal(thread[0].body, 'Added revenue slide draft!');
});

test('Seeds 4 starter groups and syncs new local groups across peers', () => {
  const { peerA, peerB } = createInitialPeers(1795020000000);
  const names = peerA.workspaces.map((w) => w.name);
  assert.ok(names.includes('Startup Squad'));
  assert.ok(names.includes('Family & Home'));
  assert.ok(names.includes('Me & Wife'));
  assert.ok(names.includes('School Friends Trip'));

  const created = createLocalWorkspace(peerA, {
    name: 'Weekend Basketball',
    notificationPersona: 'savage_roast',
    defaultBoardMode: 'simple_list',
    memberNames: ['Sam', 'Jordan'],
    nowMs: 1795020050000,
  });

  assert.ok(created.nextState.members.some((m) => m.workspaceId === created.workspaceId && m.displayName === 'Sam'));
  const syncedB = applyRemoteSyncEvent(peerB, created.event, 1795020055000).nextState;
  assert.ok(syncedB.workspaces.some((w) => w.id === created.workspaceId && w.name === 'Weekend Basketball'));
  assert.ok(syncedB.members.some((m) => m.workspaceId === created.workspaceId && m.id === 'mem-maya'));
});

test('Archive sticky note, delete task, add member, rename, and invite join sync across peers', () => {
  const { peerA, peerB } = createInitialPeers(1795020000000);

  // Archive sticky note
  const archived = archiveLocalStickyNote(peerA, {
    workspaceId: 'ws-startup',
    noteId: 'note-1',
    nowMs: 1795020060000,
  });
  assert.equal(archived.nextState.stickyNotes.find((n) => n.id === 'note-1')?.isArchived, true);
  const bAfterArchive = applyRemoteSyncEvent(peerB, archived.event, 1795020065000).nextState;
  assert.equal(bAfterArchive.stickyNotes.find((n) => n.id === 'note-1')?.isArchived, true);

  // Delete task and its comments
  const deleted = deleteLocalTask(archived.nextState, {
    workspaceId: 'ws-startup',
    taskId: 'task-2',
    nowMs: 1795020070000,
  });
  assert.equal(deleted.nextState.tasks.some((t) => t.id === 'task-2'), false);
  const bAfterDelete = applyRemoteSyncEvent(bAfterArchive, deleted.event, 1795020075000).nextState;
  assert.equal(bAfterDelete.tasks.some((t) => t.id === 'task-2'), false);

  // Add member & rename workspace
  const addedMember = addLocalMember(deleted.nextState, {
    workspaceId: 'ws-startup',
    displayName: 'Alex Rivera',
    nowMs: 1795020080000,
  });
  const bAfterMember = applyRemoteSyncEvent(bAfterDelete, addedMember.event, 1795020085000).nextState;
  assert.ok(bAfterMember.members.some((m) => m.workspaceId === 'ws-startup' && m.displayName === 'Alex Rivera'));

  const renamed = renameLocalWorkspace(addedMember.nextState, 'ws-startup', 'Founders Alpha', 1795020090000);
  const bAfterRename = applyRemoteSyncEvent(bAfterMember, renamed.event, 1795020095000).nextState;
  assert.equal(bAfterRename.workspaces.find((w) => w.id === 'ws-startup')?.name, 'Founders Alpha');

  // Join existing workspace by invite code
  const existingJoin = joinWorkspaceByInviteCode(bAfterRename, {
    inviteInput: 'pactsync://join/ws-family',
  });
  assert.equal(existingJoin.alreadyMember, true);
  assert.equal(existingJoin.workspaceId, 'ws-family');

  // Join new workspace by invite link
  const newJoin = joinWorkspaceByInviteCode(bAfterRename, {
    inviteInput: 'pactsync://join/beach-2026',
    groupNameFallback: 'Beach House Crew',
    nowMs: 1795020100000,
  });
  assert.equal(newJoin.alreadyMember, false);
  assert.ok(newJoin.nextState.workspaces.some((w) => w.name === 'Beach House Crew'));
});
