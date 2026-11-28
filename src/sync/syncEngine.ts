import {
  compareHlc,
  formatHlc,
  parseHlc,
  receiveRemoteHlc,
  tickLocalHlc,
} from './hlc';
import type {
  ChatMessageRow,
  ChatMessageType,
  ConflictLogEntry,
  NotificationPersona,
  PeerDatabaseState,
  StickyNoteRow,
  SyncEvent,
  TaskRow,
  TaskStatus,
} from './types';

export class TaskOwnershipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TaskOwnershipError';
  }
}

export function taskRequiresOwnership(status: TaskStatus): boolean {
  return status === 'todo' || status === 'doing';
}

export function validateTaskOwnership(
  targetStatus: TaskStatus,
  assigneeId: string | null,
  dueAtMs: number | null,
): void {
  if (!taskRequiresOwnership(targetStatus)) return;
  const hasAssignee = typeof assigneeId === 'string' && assigneeId.trim().length > 0;
  const hasDue = typeof dueAtMs === 'number' && dueAtMs > 0;
  if (!hasAssignee || !hasDue) {
    throw new TaskOwnershipError(
      `Strict Ownership Rule: Cannot move task to "${targetStatus}" without a single assigned member and a due date/time.`,
    );
  }
}

export function formatPersonaReminder(
  persona: NotificationPersona,
  taskTitle: string,
  kind: 'deadline' | 'stagnation',
  hours = 2,
): string {
  if (kind === 'deadline') {
    const label = hours === 1 ? 'in 1 hour' : `in ${hours} hours`;
    switch (persona) {
      case 'warm_supportive':
        return `Friendly heads-up: '${taskTitle}' is due ${label}. Need a hand?`;
      case 'startup_hustle':
        return `Clock is ticking (${label}): '${taskTitle}'. Ship it or unblock now.`;
      case 'savage_roast':
        return `Due ${label} and '${taskTitle}' isn't done? Bold strategy. Move it.`;
    }
  }

  switch (persona) {
    case 'warm_supportive':
      return `Checking in gently: '${taskTitle}' has been waiting 48h in To Do. Ready to start?`;
    case 'startup_hustle':
      return `48h untouched in To Do: '${taskTitle}'. Move it to Doing or cut it.`;
    case 'savage_roast':
      return `Still in 'To Do' after 48h? At this speed your startup will launch in 2035. Get moving.`;
  }
}

let seqCounter = 100;
function nextId(prefix: string): string {
  seqCounter += 1;
  return `${prefix}-${seqCounter.toString(36)}`;
}

export function clonePeerState(state: PeerDatabaseState): PeerDatabaseState {
  return structuredClone(state);
}

function advancePeerClock(peer: PeerDatabaseState, nowMs: number): { hlcStr: string; lamport: number } {
  const current = parseHlc(peer.currentHlc);
  const next = tickLocalHlc(current, nowMs, peer.deviceId);
  const hlcStr = formatHlc(next);
  peer.currentHlc = hlcStr;
  peer.lamportCounter += 1;
  return { hlcStr, lamport: peer.lamportCounter };
}

export function createLocalStickyNote(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    content: string;
    colorHex?: string;
    posX?: number;
    posY?: number;
    clusterId?: string | null;
    audioDurationMs?: number | null;
    audioDataUrl?: string | null;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const content = params.content.trim();
  if (!content) {
    throw new Error('Sticky note content cannot be empty.');
  }

  const next = clonePeerState(peer);
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);
  const noteId = nextId('note');

  const note: StickyNoteRow = {
    id: noteId,
    workspaceId: params.workspaceId,
    authorId: next.memberId,
    content,
    colorHex: params.colorHex ?? '#FEF3C7',
    posX: params.posX ?? 80 + ((next.stickyNotes.length * 44) % 360),
    posY: params.posY ?? 60 + ((next.stickyNotes.length * 36) % 240),
    clusterId: params.clusterId ?? null,
    audioDurationMs: params.audioDurationMs ?? null,
    audioDataUrl: params.audioDataUrl ?? null,
    promotedTaskId: null,
    isArchived: false,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    positionHlc: hlcStr,
    contentHlc: hlcStr,
  };

  next.stickyNotes.push(note);

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'sticky_note.created',
    entityType: 'sticky_note',
    entityId: noteId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: { ...note },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function moveLocalStickyNote(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    noteId: string;
    posX: number;
    posY: number;
    clusterId?: string | null;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const existing = peer.stickyNotes.find((n) => n.id === params.noteId);
  if (!existing) {
    throw new Error(`Sticky note not found: ${params.noteId}`);
  }

  const next = clonePeerState(peer);
  const target = next.stickyNotes.find((n) => n.id === params.noteId)!;
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);

  target.posX = Math.round(params.posX);
  target.posY = Math.round(params.posY);
  if (params.clusterId !== undefined) {
    target.clusterId = params.clusterId;
  }
  target.updatedAtMs = nowMs;
  target.positionHlc = hlcStr;

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'sticky_note.moved',
    entityType: 'sticky_note',
    entityId: params.noteId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: {
      posX: target.posX,
      posY: target.posY,
      clusterId: target.clusterId,
      updatedAtMs: nowMs,
    },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function editLocalStickyNote(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    noteId: string;
    content: string;
    colorHex?: string;
    clusterId?: string | null;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const trimmed = params.content.trim();
  if (!trimmed) {
    throw new Error('Sticky note content cannot be empty.');
  }
  const existing = peer.stickyNotes.find((n) => n.id === params.noteId);
  if (!existing) {
    throw new Error(`Sticky note not found: ${params.noteId}`);
  }

  const next = clonePeerState(peer);
  const target = next.stickyNotes.find((n) => n.id === params.noteId)!;
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);

  target.content = trimmed;
  if (params.colorHex) {
    target.colorHex = params.colorHex;
  }
  if (params.clusterId !== undefined) {
    target.clusterId = params.clusterId;
  }
  target.updatedAtMs = nowMs;
  target.contentHlc = hlcStr;

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'sticky_note.edited',
    entityType: 'sticky_note',
    entityId: params.noteId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: {
      content: target.content,
      colorHex: target.colorHex,
      clusterId: target.clusterId,
      updatedAtMs: nowMs,
    },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function archiveLocalStickyNote(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    noteId: string;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const existing = peer.stickyNotes.find((n) => n.id === params.noteId);
  if (!existing) {
    throw new Error(`Sticky note not found: ${params.noteId}`);
  }

  const next = clonePeerState(peer);
  const target = next.stickyNotes.find((n) => n.id === params.noteId)!;
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);

  target.isArchived = true;
  target.updatedAtMs = nowMs;
  target.contentHlc = hlcStr;

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'sticky_note.archived',
    entityType: 'sticky_note',
    entityId: params.noteId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: {
      isArchived: true,
      updatedAtMs: nowMs,
    },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function castLocalVote(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    stickyNoteId: string;
    sessionId: string;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const existingVotes = peer.votes.filter(
    (v) =>
      v.workspaceId === params.workspaceId &&
      v.sessionId === params.sessionId &&
      v.memberId === peer.memberId,
  );
  if (existingVotes.length >= 3) {
    throw new Error('Vote limit reached: each member gets 3 dot-vote tokens per session.');
  }

  const next = clonePeerState(peer);
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);
  const voteId = `${params.sessionId}_${params.stickyNoteId}_${next.memberId}_${existingVotes.length}`;

  const vote = {
    id: voteId,
    workspaceId: params.workspaceId,
    stickyNoteId: params.stickyNoteId,
    memberId: next.memberId,
    sessionId: params.sessionId,
    createdAtMs: nowMs,
    hlcTimestamp: hlcStr,
  };

  next.votes.push(vote);

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'vote.cast',
    entityType: 'vote',
    entityId: voteId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: { ...vote },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function createLocalTask(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    title: string;
    description?: string;
    status?: TaskStatus;
    assigneeId?: string | null;
    dueAtMs?: number | null;
    sourceNoteId?: string | null;
    sourceChatMessageId?: string | null;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const title = params.title.trim();
  if (!title) {
    throw new Error('Task title is required.');
  }
  const status = params.status ?? 'backlog';
  const assigneeId = params.assigneeId ?? null;
  const dueAtMs = params.dueAtMs ?? null;

  validateTaskOwnership(status, assigneeId, dueAtMs);

  const next = clonePeerState(peer);
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);
  const taskId = nextId('task');

  const task: TaskRow = {
    id: taskId,
    workspaceId: params.workspaceId,
    title,
    description: (params.description ?? '').trim(),
    status,
    assigneeId,
    dueAtMs,
    sourceNoteId: params.sourceNoteId ?? null,
    sourceChatMessageId: params.sourceChatMessageId ?? null,
    positionOrder: next.tasks.length,
    isOverdueFlagged: false,
    createdByMemberId: next.memberId,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    titleHlc: hlcStr,
    descriptionHlc: hlcStr,
    statusHlc: hlcStr,
    assigneeHlc: hlcStr,
    dueAtHlc: hlcStr,
    overdueHlc: hlcStr,
  };

  next.tasks.push(task);

  if (params.sourceNoteId) {
    const note = next.stickyNotes.find((n) => n.id === params.sourceNoteId);
    if (note) {
      note.promotedTaskId = taskId;
    }
  }

  if (params.sourceChatMessageId) {
    const msg = next.chatMessages.find((m) => m.id === params.sourceChatMessageId);
    if (msg) {
      msg.convertedTaskId = taskId;
    }
  }

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'task.created',
    entityType: 'task',
    entityId: taskId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: {
      id: task.id,
      workspaceId: task.workspaceId,
      title: task.title,
      description: task.description,
      status: task.status,
      assigneeId: task.assigneeId,
      dueAtMs: task.dueAtMs,
      sourceNoteId: task.sourceNoteId,
      sourceChatMessageId: task.sourceChatMessageId,
      createdByMemberId: task.createdByMemberId,
      createdAtMs: task.createdAtMs,
      updatedAtMs: task.updatedAtMs,
    },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function updateLocalTaskFields(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    taskId: string;
    title?: string;
    description?: string;
    status?: TaskStatus;
    assigneeId?: string | null;
    dueAtMs?: number | null;
    isOverdueFlagged?: boolean;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const existing = peer.tasks.find((t) => t.id === params.taskId);
  if (!existing) {
    throw new Error(`Task not found: ${params.taskId}`);
  }

  const effectiveStatus = params.status ?? existing.status;
  const effectiveAssignee =
    params.assigneeId !== undefined ? params.assigneeId : existing.assigneeId;
  const effectiveDueAt =
    params.dueAtMs !== undefined ? params.dueAtMs : existing.dueAtMs;

  validateTaskOwnership(effectiveStatus, effectiveAssignee, effectiveDueAt);

  const next = clonePeerState(peer);
  const target = next.tasks.find((t) => t.id === params.taskId)!;
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);

  const fields: Record<string, { value: unknown; hlc: string }> = {};

  if (params.title !== undefined) {
    const trimmed = params.title.trim();
    if (!trimmed) throw new Error('Task title cannot be empty.');
    target.title = trimmed;
    target.titleHlc = hlcStr;
    fields.title = { value: trimmed, hlc: hlcStr };
  }
  if (params.description !== undefined) {
    const trimmed = params.description.trim();
    target.description = trimmed;
    target.descriptionHlc = hlcStr;
    fields.description = { value: trimmed, hlc: hlcStr };
  }
  if (params.status !== undefined) {
    target.status = params.status;
    target.statusHlc = hlcStr;
    fields.status = { value: params.status, hlc: hlcStr };
  }
  if (params.assigneeId !== undefined) {
    target.assigneeId = params.assigneeId;
    target.assigneeHlc = hlcStr;
    fields.assigneeId = { value: params.assigneeId, hlc: hlcStr };
  }
  if (params.dueAtMs !== undefined) {
    target.dueAtMs = params.dueAtMs;
    target.dueAtHlc = hlcStr;
    fields.dueAtMs = { value: params.dueAtMs, hlc: hlcStr };
  }
  if (params.isOverdueFlagged !== undefined) {
    target.isOverdueFlagged = params.isOverdueFlagged;
    target.overdueHlc = hlcStr;
    fields.isOverdueFlagged = { value: params.isOverdueFlagged, hlc: hlcStr };
  }

  target.updatedAtMs = nowMs;

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'task.fields_updated',
    entityType: 'task',
    entityId: params.taskId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: {
      fields,
      updatedAtMs: nowMs,
    },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function deleteLocalTask(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    taskId: string;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const existing = peer.tasks.find((t) => t.id === params.taskId);
  if (!existing) {
    throw new Error(`Task not found: ${params.taskId}`);
  }

  const next = clonePeerState(peer);
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);

  next.tasks = next.tasks.filter((t) => t.id !== params.taskId);
  next.chatMessages = next.chatMessages.filter((m) => m.taskId !== params.taskId);

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'task.deleted',
    entityType: 'task',
    entityId: params.taskId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: { deletedAtMs: nowMs },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function sendLocalChatMessage(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    body: string;
    taskId?: string | null;
    replyToMessageId?: string | null;
    messageType?: ChatMessageType;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const body = params.body.trim();
  if (!body) {
    throw new Error('Message cannot be empty.');
  }

  const next = clonePeerState(peer);
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);
  const msgId = nextId('msg');

  const msg: ChatMessageRow = {
    id: msgId,
    workspaceId: params.workspaceId,
    taskId: params.taskId ?? null,
    senderId: next.memberId,
    body,
    messageType: params.messageType ?? 'user',
    replyToMessageId: params.replyToMessageId ?? null,
    convertedTaskId: null,
    createdAtMs: nowMs,
    hlcTimestamp: hlcStr,
  };

  next.chatMessages.push(msg);

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'chat_message.sent',
    entityType: 'chat_message',
    entityId: msgId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: { ...msg },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function updateWorkspacePersona(
  peer: PeerDatabaseState,
  workspaceId: string,
  persona: NotificationPersona,
  nowMs = Date.now(),
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const next = clonePeerState(peer);
  const ws = next.workspaces.find((w) => w.id === workspaceId);
  if (!ws) throw new Error(`Workspace not found: ${workspaceId}`);

  const { hlcStr, lamport } = advancePeerClock(next, nowMs);
  ws.notificationPersona = persona;
  ws.updatedAtMs = nowMs;
  ws.hlcTimestamp = hlcStr;

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'workspace.upserted',
    entityType: 'workspace',
    entityId: workspaceId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: { ...ws },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function createLocalWorkspace(
  peer: PeerDatabaseState,
  params: {
    name: string;
    notificationPersona?: NotificationPersona;
    defaultBoardMode?: 'simple_list' | 'kanban';
    memberNames?: string[];
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent; workspaceId: string } {
  const name = params.name.trim();
  if (!name) {
    throw new Error('Group name cannot be empty.');
  }

  const next = clonePeerState(peer);
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);
  const workspaceId = nextId('ws');

  const workspace: PeerDatabaseState['workspaces'][0] = {
    id: workspaceId,
    name,
    inviteSecretKey: `pactsync://join/${workspaceId}`,
    notificationPersona: params.notificationPersona ?? 'warm_supportive',
    defaultBoardMode: params.defaultBoardMode ?? 'simple_list',
    createdByMemberId: next.memberId,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    hlcTimestamp: hlcStr,
  };

  next.workspaces.push(workspace);
  next.members.push(
    {
      id: 'mem-maya',
      workspaceId,
      displayName: 'Maya Chen',
      avatarColorHex: '#0EA5E9',
      deviceId: 'dev-maya-01',
      role: next.memberId === 'mem-maya' ? 'owner' : 'member',
      joinedAtMs: nowMs,
      hlcTimestamp: hlcStr,
    },
    {
      id: 'mem-liam',
      workspaceId,
      displayName: 'Liam Patel',
      avatarColorHex: '#10B981',
      deviceId: 'dev-liam-02',
      role: next.memberId === 'mem-liam' ? 'owner' : 'member',
      joinedAtMs: nowMs + 1,
      hlcTimestamp: hlcStr,
    },
  );

  const palette = ['#F97316', '#8B5CF6', '#EC4899', '#14B8A6'];
  const extraNames = (params.memberNames ?? [])
    .map((n) => n.trim())
    .filter((n) => n.length > 0 && !['maya', 'maya chen', 'liam', 'liam patel'].includes(n.toLowerCase()));

  extraNames.forEach((displayName, idx) => {
    next.members.push({
      id: nextId('mem'),
      workspaceId,
      displayName,
      avatarColorHex: palette[idx % palette.length],
      deviceId: nextId('dev'),
      role: 'member',
      joinedAtMs: nowMs + 2 + idx,
      hlcTimestamp: hlcStr,
    });
  });

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'workspace.upserted',
    entityType: 'workspace',
    entityId: workspaceId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: { ...workspace },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event, workspaceId };
}

export function renameLocalWorkspace(
  peer: PeerDatabaseState,
  workspaceId: string,
  name: string,
  nowMs = Date.now(),
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Group name cannot be empty.');
  }
  const next = clonePeerState(peer);
  const ws = next.workspaces.find((w) => w.id === workspaceId);
  if (!ws) throw new Error(`Workspace not found: ${workspaceId}`);

  const { hlcStr, lamport } = advancePeerClock(next, nowMs);
  ws.name = trimmed;
  ws.updatedAtMs = nowMs;
  ws.hlcTimestamp = hlcStr;

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'workspace.upserted',
    entityType: 'workspace',
    entityId: workspaceId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: { ...ws },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function addLocalMember(
  peer: PeerDatabaseState,
  params: {
    workspaceId: string;
    displayName: string;
    avatarColorHex?: string;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent } {
  const displayName = params.displayName.trim();
  if (!displayName) {
    throw new Error('Member name cannot be empty.');
  }

  const next = clonePeerState(peer);
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);
  const memberId = nextId('mem');
  const palette = ['#F97316', '#8B5CF6', '#EC4899', '#14B8A6', '#0EA5E9'];
  const color =
    params.avatarColorHex ??
    palette[next.members.filter((m) => m.workspaceId === params.workspaceId).length % palette.length];

  const member = {
    id: memberId,
    workspaceId: params.workspaceId,
    displayName,
    avatarColorHex: color,
    deviceId: nextId('dev'),
    role: 'member' as const,
    joinedAtMs: nowMs,
    hlcTimestamp: hlcStr,
  };

  next.members.push(member);

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId: params.workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'member.joined',
    entityType: 'member',
    entityId: memberId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: { ...member },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return { nextState: next, event };
}

export function joinWorkspaceByInviteCode(
  peer: PeerDatabaseState,
  params: {
    inviteInput: string;
    groupNameFallback?: string;
    nowMs?: number;
  },
): { nextState: PeerDatabaseState; event: SyncEvent | null; workspaceId: string; alreadyMember: boolean } {
  const raw = params.inviteInput.trim();
  if (!raw) {
    throw new Error('Enter an invite link or group code.');
  }

  const normalized = raw.replace(/^pactsync:\/\/join\//i, '').trim();
  const existing = peer.workspaces.find(
    (w) =>
      w.inviteSecretKey.toLowerCase() === raw.toLowerCase() ||
      w.inviteSecretKey.toLowerCase().endsWith(`/${normalized.toLowerCase()}`) ||
      w.id.toLowerCase() === normalized.toLowerCase(),
  );

  if (existing) {
    return {
      nextState: peer,
      event: null,
      workspaceId: existing.id,
      alreadyMember: true,
    };
  }

  const next = clonePeerState(peer);
  const nowMs = params.nowMs ?? Date.now();
  const { hlcStr, lamport } = advancePeerClock(next, nowMs);
  const workspaceId = normalized.startsWith('ws-') ? normalized : `ws-${normalized.replace(/[^a-z0-9-]/gi, '').slice(0, 14) || nextId('join')}`;
  const groupName = params.groupNameFallback?.trim() || `Squad ${normalized.slice(0, 10)}`;

  const workspace: PeerDatabaseState['workspaces'][0] = {
    id: workspaceId,
    name: groupName,
    inviteSecretKey: raw.startsWith('pactsync://') ? raw : `pactsync://join/${normalized}`,
    notificationPersona: 'warm_supportive',
    defaultBoardMode: 'simple_list',
    createdByMemberId: next.memberId,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    hlcTimestamp: hlcStr,
  };

  next.workspaces.push(workspace);
  next.members.push(
    {
      id: 'mem-maya',
      workspaceId,
      displayName: 'Maya Chen',
      avatarColorHex: '#0EA5E9',
      deviceId: 'dev-maya-01',
      role: next.memberId === 'mem-maya' ? 'owner' : 'member',
      joinedAtMs: nowMs,
      hlcTimestamp: hlcStr,
    },
    {
      id: 'mem-liam',
      workspaceId,
      displayName: 'Liam Patel',
      avatarColorHex: '#10B981',
      deviceId: 'dev-liam-02',
      role: next.memberId === 'mem-liam' ? 'owner' : 'member',
      joinedAtMs: nowMs + 1,
      hlcTimestamp: hlcStr,
    },
  );

  const event: SyncEvent = {
    schemaVersion: 1,
    eventId: nextId('evt'),
    workspaceId,
    senderId: next.memberId,
    deviceId: next.deviceId,
    eventType: 'workspace.upserted',
    entityType: 'workspace',
    entityId: workspaceId,
    lamportCounter: lamport,
    hlcTimestamp: hlcStr,
    createdAtMs: nowMs,
    payload: { ...workspace },
  };

  next.outbox.push({
    id: nextId('obx'),
    event,
    status: 'pending',
    retryCount: 0,
    ackedAtMs: null,
  });

  return {
    nextState: next,
    event,
    workspaceId,
    alreadyMember: false,
  };
}

export function applyRemoteSyncEvent(
  receiver: PeerDatabaseState,
  event: SyncEvent,
  nowMs = Date.now(),
): { nextState: PeerDatabaseState; log: ConflictLogEntry } {
  if (
    event.deviceId === receiver.deviceId ||
    receiver.processedEventIds.includes(event.eventId)
  ) {
    return {
      nextState: receiver,
      log: {
        id: nextId('clog'),
        timestampMs: nowMs,
        receiverDeviceId: receiver.deviceId,
        senderDeviceId: event.deviceId,
        eventId: event.eventId,
        eventType: event.eventType,
        entityId: event.entityId,
        resolution: 'deduplicated',
        detail: 'Packet already processed or originated locally.',
      },
    };
  }

  const next = clonePeerState(receiver);
  const advancedHlc = receiveRemoteHlc(
    parseHlc(next.currentHlc),
    parseHlc(event.hlcTimestamp),
    nowMs,
    next.deviceId,
  );
  next.currentHlc = formatHlc(advancedHlc);
  next.processedEventIds.push(event.eventId);

  let resolution: ConflictLogEntry['resolution'] = 'applied';
  let detail = `Applied ${event.eventType} on ${event.entityId}.`;

  switch (event.eventType) {
    case 'workspace.upserted': {
      const p = event.payload as unknown as {
        name: string;
        notificationPersona: NotificationPersona;
        defaultBoardMode: 'simple_list' | 'kanban';
        updatedAtMs: number;
      };
      const existing = next.workspaces.find((w) => w.id === event.entityId);
      if (!existing) {
        next.workspaces.push({
          ...(event.payload as unknown as PeerDatabaseState['workspaces'][0]),
          hlcTimestamp: event.hlcTimestamp,
        });
        if (!next.members.some((m) => m.workspaceId === event.entityId)) {
          next.members.push(
            {
              id: 'mem-maya',
              workspaceId: event.entityId,
              displayName: 'Maya Chen',
              avatarColorHex: '#0EA5E9',
              deviceId: 'dev-maya-01',
              role: 'owner',
              joinedAtMs: nowMs,
              hlcTimestamp: event.hlcTimestamp,
            },
            {
              id: 'mem-liam',
              workspaceId: event.entityId,
              displayName: 'Liam Patel',
              avatarColorHex: '#10B981',
              deviceId: 'dev-liam-02',
              role: 'member',
              joinedAtMs: nowMs + 1,
              hlcTimestamp: event.hlcTimestamp,
            },
          );
        }
      } else if (compareHlc(event.hlcTimestamp, existing.hlcTimestamp) > 0) {
        existing.name = p.name;
        existing.notificationPersona = p.notificationPersona;
        existing.defaultBoardMode = p.defaultBoardMode;
        existing.updatedAtMs = p.updatedAtMs;
        existing.hlcTimestamp = event.hlcTimestamp;
        resolution = 'lww_won';
        detail = `Workspace settings updated via HLC ${event.hlcTimestamp}.`;
      } else {
        resolution = 'lww_discarded';
        detail = `Ignored older workspace update (${event.hlcTimestamp} <= ${existing.hlcTimestamp}).`;
      }
      break;
    }

    case 'sticky_note.created': {
      const exists = next.stickyNotes.some((n) => n.id === event.entityId);
      if (!exists) {
        const p = event.payload as unknown as StickyNoteRow;
        next.stickyNotes.push({
          ...p,
          positionHlc: event.hlcTimestamp,
          contentHlc: event.hlcTimestamp,
        });
        resolution = 'set_merged';
        detail = `Appended sticky note "${p.content.slice(0, 28)}" to local canvas.`;
      } else {
        resolution = 'deduplicated';
      }
      break;
    }

    case 'sticky_note.moved': {
      const existing = next.stickyNotes.find((n) => n.id === event.entityId);
      if (!existing) break;
      if (compareHlc(event.hlcTimestamp, existing.positionHlc) > 0) {
        const p = event.payload as unknown as {
          posX: number;
          posY: number;
          clusterId?: string | null;
          updatedAtMs: number;
        };
        existing.posX = Number(p.posX);
        existing.posY = Number(p.posY);
        if (p.clusterId !== undefined) {
          existing.clusterId = p.clusterId;
        }
        existing.updatedAtMs = p.updatedAtMs ?? nowMs;
        existing.positionHlc = event.hlcTimestamp;
        resolution = 'lww_won';
        detail = `Moved sticky note ${event.entityId} to (${existing.posX}, ${existing.posY}).`;
      } else {
        resolution = 'lww_discarded';
        detail = `Ignored older sticky note move for ${event.entityId}.`;
      }
      break;
    }

    case 'sticky_note.edited': {
      const existing = next.stickyNotes.find((n) => n.id === event.entityId);
      if (!existing) break;
      if (compareHlc(event.hlcTimestamp, existing.contentHlc) > 0) {
        const p = event.payload as unknown as {
          content: string;
          colorHex?: string;
          clusterId?: string | null;
          updatedAtMs: number;
        };
        existing.content = p.content;
        if (p.colorHex) existing.colorHex = p.colorHex;
        if (p.clusterId !== undefined) existing.clusterId = p.clusterId;
        existing.updatedAtMs = p.updatedAtMs ?? nowMs;
        existing.contentHlc = event.hlcTimestamp;
        resolution = 'lww_won';
        detail = `Updated sticky note content via HLC ${event.hlcTimestamp}.`;
      } else {
        resolution = 'lww_discarded';
      }
      break;
    }

    case 'sticky_note.archived': {
      const existing = next.stickyNotes.find((n) => n.id === event.entityId);
      if (!existing) break;
      if (compareHlc(event.hlcTimestamp, existing.contentHlc) > 0) {
        existing.isArchived = true;
        existing.updatedAtMs = (event.payload.updatedAtMs as number) ?? nowMs;
        existing.contentHlc = event.hlcTimestamp;
        resolution = 'lww_won';
        detail = `Archived sticky note ${event.entityId}.`;
      } else {
        resolution = 'lww_discarded';
      }
      break;
    }

    case 'member.joined': {
      const p = event.payload as unknown as PeerDatabaseState['members'][0];
      const exists = next.members.some(
        (m) => m.workspaceId === event.workspaceId && m.id === event.entityId,
      );
      if (!exists) {
        next.members.push({ ...p, hlcTimestamp: event.hlcTimestamp });
        resolution = 'set_merged';
        detail = `Added member ${p.displayName} to group.`;
      } else {
        resolution = 'deduplicated';
      }
      break;
    }

    case 'task.deleted': {
      const before = next.tasks.length;
      next.tasks = next.tasks.filter((t) => t.id !== event.entityId);
      next.chatMessages = next.chatMessages.filter((m) => m.taskId !== event.entityId);
      if (next.tasks.length < before) {
        resolution = 'applied';
        detail = `Deleted task ${event.entityId}.`;
      } else {
        resolution = 'deduplicated';
      }
      break;
    }

    case 'vote.cast': {
      const p = event.payload as unknown as {
        id: string;
        workspaceId: string;
        stickyNoteId: string;
        memberId: string;
        sessionId: string;
        createdAtMs: number;
      };
      const memberCount = next.votes.filter(
        (v) =>
          v.workspaceId === event.workspaceId &&
          v.sessionId === p.sessionId &&
          v.memberId === p.memberId,
      ).length;
      const alreadyExists = next.votes.some((v) => v.id === event.entityId);
      if (!alreadyExists && memberCount < 3) {
        next.votes.push({
          ...p,
          hlcTimestamp: event.hlcTimestamp,
        });
        resolution = 'set_merged';
        detail = `Merged dot-vote token on ${p.stickyNoteId} (${memberCount + 1}/3 used).`;
      } else {
        resolution = 'deduplicated';
        detail = 'Skipped duplicate or >3 token vote.';
      }
      break;
    }

    case 'task.created': {
      const exists = next.tasks.some((t) => t.id === event.entityId);
      if (!exists) {
        const p = event.payload as unknown as TaskRow;
        next.tasks.push({
          ...p,
          positionOrder: next.tasks.length,
          isOverdueFlagged: false,
          titleHlc: event.hlcTimestamp,
          descriptionHlc: event.hlcTimestamp,
          statusHlc: event.hlcTimestamp,
          assigneeHlc: event.hlcTimestamp,
          dueAtHlc: event.hlcTimestamp,
          overdueHlc: event.hlcTimestamp,
        });
        if (p.sourceNoteId) {
          const note = next.stickyNotes.find((n) => n.id === p.sourceNoteId);
          if (note) note.promotedTaskId = event.entityId;
        }
        if (p.sourceChatMessageId) {
          const msg = next.chatMessages.find((m) => m.id === p.sourceChatMessageId);
          if (msg) msg.convertedTaskId = event.entityId;
        }
        resolution = 'set_merged';
        detail = `Created task "${p.title}" from peer packet.`;
      }
      break;
    }

    case 'task.fields_updated': {
      const existing = next.tasks.find((t) => t.id === event.entityId);
      if (!existing) break;

      const fields = (event.payload.fields ?? {}) as Record<
        string,
        { value: unknown; hlc: string }
      >;
      const winners: string[] = [];
      const losers: string[] = [];

      if (fields.title) {
        if (compareHlc(fields.title.hlc, existing.titleHlc) > 0) {
          existing.title = String(fields.title.value);
          existing.titleHlc = fields.title.hlc;
          winners.push(`title="${existing.title}"`);
        } else {
          losers.push('title');
        }
      }
      if (fields.description) {
        if (compareHlc(fields.description.hlc, existing.descriptionHlc) > 0) {
          existing.description = String(fields.description.value);
          existing.descriptionHlc = fields.description.hlc;
          winners.push('description');
        } else {
          losers.push('description');
        }
      }
      if (fields.status) {
        if (compareHlc(fields.status.hlc, existing.statusHlc) > 0) {
          existing.status = fields.status.value as TaskStatus;
          existing.statusHlc = fields.status.hlc;
          winners.push(`status=${existing.status}`);
        } else {
          losers.push(`status (kept ${existing.status})`);
        }
      }
      if (fields.assigneeId) {
        if (compareHlc(fields.assigneeId.hlc, existing.assigneeHlc) > 0) {
          existing.assigneeId = fields.assigneeId.value as string | null;
          existing.assigneeHlc = fields.assigneeId.hlc;
          winners.push(`assignee=${existing.assigneeId ?? 'none'}`);
        } else {
          losers.push('assignee');
        }
      }
      if (fields.dueAtMs) {
        if (compareHlc(fields.dueAtMs.hlc, existing.dueAtHlc) > 0) {
          existing.dueAtMs = fields.dueAtMs.value as number | null;
          existing.dueAtHlc = fields.dueAtMs.hlc;
          winners.push('dueAtMs');
        } else {
          losers.push('dueAtMs');
        }
      }
      if (fields.isOverdueFlagged) {
        if (compareHlc(fields.isOverdueFlagged.hlc, existing.overdueHlc) > 0) {
          existing.isOverdueFlagged = Boolean(fields.isOverdueFlagged.value);
          existing.overdueHlc = fields.isOverdueFlagged.hlc;
          winners.push(`overdue=${existing.isOverdueFlagged}`);
        } else {
          losers.push('isOverdueFlagged');
        }
      }

      if (
        taskRequiresOwnership(existing.status) &&
        (!existing.assigneeId || !existing.dueAtMs)
      ) {
        existing.status = 'backlog';
      }

      existing.updatedAtMs =
        typeof event.payload.updatedAtMs === 'number'
          ? event.payload.updatedAtMs
          : nowMs;

      if (winners.length > 0) {
        resolution = 'lww_won';
        detail = `LWW accepted [${winners.join(', ')}]${
          losers.length ? `; discarded older [${losers.join(', ')}]` : ''
        }.`;
      } else {
        resolution = 'lww_discarded';
        detail = `LWW kept local fields; discarded stale [${losers.join(', ')}].`;
      }
      break;
    }

    case 'chat_message.sent': {
      const exists = next.chatMessages.some((m) => m.id === event.entityId);
      if (!exists) {
        const p = event.payload as unknown as ChatMessageRow;
        next.chatMessages.push({
          ...p,
          hlcTimestamp: event.hlcTimestamp,
        });
        next.chatMessages.sort((a, b) => compareHlc(a.hlcTimestamp, b.hlcTimestamp));
        resolution = 'set_merged';
        detail = `Appended message "${p.body.slice(0, 32)}" ordered by HLC.`;
      }
      break;
    }

    default:
      break;
  }

  return {
    nextState: next,
    log: {
      id: nextId('clog'),
      timestampMs: nowMs,
      receiverDeviceId: receiver.deviceId,
      senderDeviceId: event.deviceId,
      eventId: event.eventId,
      eventType: event.eventType,
      entityId: event.entityId,
      resolution,
      detail,
    },
  };
}

export function createInitialPeers(baseTimeMs = 1795020000000): {
  peerA: PeerDatabaseState;
  peerB: PeerDatabaseState;
} {
  const initHlcA = formatHlc({ wallMs: baseTimeMs, counter: 0, nodeId: 'dev-maya-01' });
  const initHlcB = formatHlc({ wallMs: baseTimeMs, counter: 0, nodeId: 'dev-liam-02' });

  const workspaces: PeerDatabaseState['workspaces'] = [
    {
      id: 'ws-startup',
      name: 'Startup Squad',
      inviteSecretKey: 'pactsync://join/sqd-9814-k2',
      notificationPersona: 'startup_hustle',
      defaultBoardMode: 'kanban',
      createdByMemberId: 'mem-maya',
      createdAtMs: baseTimeMs,
      updatedAtMs: baseTimeMs,
      hlcTimestamp: initHlcA,
    },
    {
      id: 'ws-family',
      name: 'Family & Home',
      inviteSecretKey: 'pactsync://join/fam-4402-m9',
      notificationPersona: 'warm_supportive',
      defaultBoardMode: 'simple_list',
      createdByMemberId: 'mem-liam',
      createdAtMs: baseTimeMs,
      updatedAtMs: baseTimeMs,
      hlcTimestamp: initHlcB,
    },
    {
      id: 'ws-couple',
      name: 'Me & Wife',
      inviteSecretKey: 'pactsync://join/cpl-7710-r4',
      notificationPersona: 'warm_supportive',
      defaultBoardMode: 'simple_list',
      createdByMemberId: 'mem-maya',
      createdAtMs: baseTimeMs + 200,
      updatedAtMs: baseTimeMs + 200,
      hlcTimestamp: initHlcA,
    },
    {
      id: 'ws-trip',
      name: 'School Friends Trip',
      inviteSecretKey: 'pactsync://join/trp-3109-z8',
      notificationPersona: 'savage_roast',
      defaultBoardMode: 'kanban',
      createdByMemberId: 'mem-maya',
      createdAtMs: baseTimeMs + 400,
      updatedAtMs: baseTimeMs + 400,
      hlcTimestamp: initHlcA,
    },
  ];

  const members: PeerDatabaseState['members'] = [
    {
      id: 'mem-maya',
      workspaceId: 'ws-startup',
      displayName: 'Maya Chen',
      avatarColorHex: '#2563EB',
      deviceId: 'dev-maya-01',
      role: 'owner',
      joinedAtMs: baseTimeMs,
      hlcTimestamp: initHlcA,
    },
    {
      id: 'mem-liam',
      workspaceId: 'ws-startup',
      displayName: 'Liam Patel',
      avatarColorHex: '#0F766E',
      deviceId: 'dev-liam-02',
      role: 'member',
      joinedAtMs: baseTimeMs + 1000,
      hlcTimestamp: initHlcB,
    },
    {
      id: 'mem-maya',
      workspaceId: 'ws-family',
      displayName: 'Maya Chen',
      avatarColorHex: '#2563EB',
      deviceId: 'dev-maya-01',
      role: 'member',
      joinedAtMs: baseTimeMs,
      hlcTimestamp: initHlcA,
    },
    {
      id: 'mem-liam',
      workspaceId: 'ws-family',
      displayName: 'Liam Patel',
      avatarColorHex: '#0F766E',
      deviceId: 'dev-liam-02',
      role: 'owner',
      joinedAtMs: baseTimeMs,
      hlcTimestamp: initHlcB,
    },
    {
      id: 'mem-maya',
      workspaceId: 'ws-couple',
      displayName: 'Maya Chen',
      avatarColorHex: '#EC4899',
      deviceId: 'dev-maya-01',
      role: 'owner',
      joinedAtMs: baseTimeMs,
      hlcTimestamp: initHlcA,
    },
    {
      id: 'mem-liam',
      workspaceId: 'ws-couple',
      displayName: 'Liam Patel',
      avatarColorHex: '#0EA5E9',
      deviceId: 'dev-liam-02',
      role: 'member',
      joinedAtMs: baseTimeMs + 1000,
      hlcTimestamp: initHlcB,
    },
    {
      id: 'mem-maya',
      workspaceId: 'ws-trip',
      displayName: 'Maya Chen',
      avatarColorHex: '#2563EB',
      deviceId: 'dev-maya-01',
      role: 'owner',
      joinedAtMs: baseTimeMs,
      hlcTimestamp: initHlcA,
    },
    {
      id: 'mem-liam',
      workspaceId: 'ws-trip',
      displayName: 'Liam Patel',
      avatarColorHex: '#0F766E',
      deviceId: 'dev-liam-02',
      role: 'member',
      joinedAtMs: baseTimeMs + 1000,
      hlcTimestamp: initHlcB,
    },
    {
      id: 'mem-sam',
      workspaceId: 'ws-trip',
      displayName: 'Samira Cruz',
      avatarColorHex: '#F97316',
      deviceId: 'dev-sam-03',
      role: 'member',
      joinedAtMs: baseTimeMs + 1200,
      hlcTimestamp: initHlcA,
    },
  ];

  const stickyNotes: StickyNoteRow[] = [
    {
      id: 'note-1',
      workspaceId: 'ws-startup',
      authorId: 'mem-maya',
      content: 'Run 5 customer pricing interviews before building billing',
      colorHex: '#FEF08A',
      posX: 40,
      posY: 48,
      clusterId: 'validation',
      audioDurationMs: 6400,
      promotedTaskId: 'task-1',
      isArchived: false,
      createdAtMs: baseTimeMs + 2000,
      updatedAtMs: baseTimeMs + 2000,
      positionHlc: initHlcA,
      contentHlc: initHlcA,
    },
    {
      id: 'note-2',
      workspaceId: 'ws-startup',
      authorId: 'mem-liam',
      content: 'Ship TestFlight beta with offline SQLite sync engine',
      colorHex: '#DBEAFE',
      posX: 304,
      posY: 56,
      clusterId: 'engineering',
      audioDurationMs: null,
      promotedTaskId: null,
      isArchived: false,
      createdAtMs: baseTimeMs + 3000,
      updatedAtMs: baseTimeMs + 3000,
      positionHlc: initHlcB,
      contentHlc: initHlcB,
    },
    {
      id: 'note-3',
      workspaceId: 'ws-family',
      authorId: 'mem-liam',
      content: 'Compare two local plumbers for kitchen sink trap',
      colorHex: '#DCFCE7',
      posX: 60,
      posY: 50,
      clusterId: 'home-repairs',
      audioDurationMs: null,
      promotedTaskId: 'task-3',
      isArchived: false,
      createdAtMs: baseTimeMs + 4000,
      updatedAtMs: baseTimeMs + 4000,
      positionHlc: initHlcB,
      contentHlc: initHlcB,
    },
    {
      id: 'note-4',
      workspaceId: 'ws-couple',
      authorId: 'mem-maya',
      content: 'Saturday sunset picnic & iced matcha by the bay',
      colorHex: '#FCE7F3',
      posX: 52,
      posY: 48,
      clusterId: 'weekend',
      audioDurationMs: null,
      promotedTaskId: 'task-4',
      isArchived: false,
      createdAtMs: baseTimeMs + 4200,
      updatedAtMs: baseTimeMs + 4200,
      positionHlc: initHlcA,
      contentHlc: initHlcA,
    },
    {
      id: 'note-5',
      workspaceId: 'ws-trip',
      authorId: 'mem-sam',
      content: 'Book 3-bedroom cabin near Lake Tahoe with firepit',
      colorHex: '#FEF08A',
      posX: 48,
      posY: 48,
      clusterId: 'lodging',
      audioDurationMs: 4800,
      promotedTaskId: 'task-5',
      isArchived: false,
      createdAtMs: baseTimeMs + 4400,
      updatedAtMs: baseTimeMs + 4400,
      positionHlc: initHlcA,
      contentHlc: initHlcA,
    },
    {
      id: 'note-6',
      workspaceId: 'ws-trip',
      authorId: 'mem-liam',
      content: 'Sunset kayak rental + playlist vote for the drive up',
      colorHex: '#DBEAFE',
      posX: 304,
      posY: 60,
      clusterId: 'activities',
      audioDurationMs: null,
      promotedTaskId: null,
      isArchived: false,
      createdAtMs: baseTimeMs + 4600,
      updatedAtMs: baseTimeMs + 4600,
      positionHlc: initHlcB,
      contentHlc: initHlcB,
    },
  ];

  const votes: PeerDatabaseState['votes'] = [
    {
      id: 'sess-1_note-1_mem-liam_0',
      workspaceId: 'ws-startup',
      stickyNoteId: 'note-1',
      memberId: 'mem-liam',
      sessionId: 'sess-1',
      createdAtMs: baseTimeMs + 5000,
      hlcTimestamp: initHlcB,
    },
  ];

  const dueSoon = baseTimeMs + 1000 * 60 * 60 * 18;
  const dueTomorrow = baseTimeMs + 1000 * 60 * 60 * 36;

  const tasks: TaskRow[] = [
    {
      id: 'task-1',
      workspaceId: 'ws-startup',
      title: 'Validate B2B pricing tiers with 5 founders',
      description: 'Use voice dump notes from Note #1',
      status: 'todo',
      assigneeId: 'mem-maya',
      dueAtMs: dueSoon,
      sourceNoteId: 'note-1',
      sourceChatMessageId: null,
      positionOrder: 0,
      isOverdueFlagged: false,
      createdByMemberId: 'mem-maya',
      createdAtMs: baseTimeMs + 6000,
      updatedAtMs: baseTimeMs + 6000,
      titleHlc: initHlcA,
      descriptionHlc: initHlcA,
      statusHlc: initHlcA,
      assigneeHlc: initHlcA,
      dueAtHlc: initHlcA,
      overdueHlc: initHlcA,
    },
    {
      id: 'task-2',
      workspaceId: 'ws-startup',
      title: 'Benchmark Drift batch insert throughput',
      description: 'Needs an owner & deadline before moving to To Do',
      status: 'backlog',
      assigneeId: null,
      dueAtMs: null,
      sourceNoteId: null,
      sourceChatMessageId: null,
      positionOrder: 1,
      isOverdueFlagged: false,
      createdByMemberId: 'mem-liam',
      createdAtMs: baseTimeMs + 7000,
      updatedAtMs: baseTimeMs + 7000,
      titleHlc: initHlcB,
      descriptionHlc: initHlcB,
      statusHlc: initHlcB,
      assigneeHlc: initHlcB,
      dueAtHlc: initHlcB,
      overdueHlc: initHlcB,
    },
    {
      id: 'task-3',
      workspaceId: 'ws-family',
      title: 'Book plumber for Thursday morning',
      description: 'Kitchen P-trap replacement',
      status: 'todo',
      assigneeId: 'mem-liam',
      dueAtMs: dueTomorrow,
      sourceNoteId: 'note-3',
      sourceChatMessageId: null,
      positionOrder: 0,
      isOverdueFlagged: false,
      createdByMemberId: 'mem-liam',
      createdAtMs: baseTimeMs + 8000,
      updatedAtMs: baseTimeMs + 8000,
      titleHlc: initHlcB,
      descriptionHlc: initHlcB,
      statusHlc: initHlcB,
      assigneeHlc: initHlcB,
      dueAtHlc: initHlcB,
      overdueHlc: initHlcB,
    },
    {
      id: 'task-4',
      workspaceId: 'ws-couple',
      title: 'Grab picnic blanket & fresh pastries for Saturday',
      description: 'Before 5 PM sunset spot',
      status: 'todo',
      assigneeId: 'mem-liam',
      dueAtMs: dueTomorrow,
      sourceNoteId: 'note-4',
      sourceChatMessageId: null,
      positionOrder: 0,
      isOverdueFlagged: false,
      createdByMemberId: 'mem-maya',
      createdAtMs: baseTimeMs + 8200,
      updatedAtMs: baseTimeMs + 8200,
      titleHlc: initHlcA,
      descriptionHlc: initHlcA,
      statusHlc: initHlcA,
      assigneeHlc: initHlcA,
      dueAtHlc: initHlcA,
      overdueHlc: initHlcA,
    },
    {
      id: 'task-5',
      workspaceId: 'ws-trip',
      title: 'Split cabin deposit & confirm Tahoe dates',
      description: 'Friday–Sunday group stay',
      status: 'doing',
      assigneeId: 'mem-sam',
      dueAtMs: dueSoon,
      sourceNoteId: 'note-5',
      sourceChatMessageId: null,
      positionOrder: 0,
      isOverdueFlagged: false,
      createdByMemberId: 'mem-maya',
      createdAtMs: baseTimeMs + 8400,
      updatedAtMs: baseTimeMs + 8400,
      titleHlc: initHlcA,
      descriptionHlc: initHlcA,
      statusHlc: initHlcA,
      assigneeHlc: initHlcA,
      dueAtHlc: initHlcA,
      overdueHlc: initHlcA,
    },
  ];

  const chatMessages: ChatMessageRow[] = [
    {
      id: 'msg-1',
      workspaceId: 'ws-startup',
      taskId: null,
      senderId: 'mem-maya',
      body: 'Added pricing interview note on the canvas. Ready to sync when you are back from the subway.',
      messageType: 'user',
      replyToMessageId: null,
      convertedTaskId: null,
      createdAtMs: baseTimeMs + 9000,
      hlcTimestamp: formatHlc({ wallMs: baseTimeMs + 9000, counter: 0, nodeId: 'dev-maya-01' }),
    },
    {
      id: 'msg-2',
      workspaceId: 'ws-startup',
      taskId: null,
      senderId: 'mem-liam',
      body: '@Maya Looks good — let us also lock in the 3 customer demo calls for Thursday afternoon.',
      messageType: 'user',
      replyToMessageId: 'msg-1',
      convertedTaskId: null,
      createdAtMs: baseTimeMs + 45000,
      hlcTimestamp: formatHlc({ wallMs: baseTimeMs + 45000, counter: 0, nodeId: 'dev-liam-02' }),
    },
    {
      id: 'msg-3',
      workspaceId: 'ws-startup',
      taskId: 'task-1',
      senderId: 'mem-liam',
      body: 'Drafted 4 pricing questions in shared doc—ready when you start the calls.',
      messageType: 'user',
      replyToMessageId: null,
      convertedTaskId: null,
      createdAtMs: baseTimeMs + 60000,
      hlcTimestamp: formatHlc({ wallMs: baseTimeMs + 60000, counter: 0, nodeId: 'dev-liam-02' }),
    },
    {
      id: 'msg-4',
      workspaceId: 'ws-family',
      taskId: null,
      senderId: 'mem-liam',
      body: 'Sink trap has a slow drip again. Should we call the plumber before Friday?',
      messageType: 'user',
      replyToMessageId: null,
      convertedTaskId: null,
      createdAtMs: baseTimeMs + 75000,
      hlcTimestamp: formatHlc({ wallMs: baseTimeMs + 75000, counter: 0, nodeId: 'dev-liam-02' }),
    },
    {
      id: 'msg-5',
      workspaceId: 'ws-family',
      taskId: null,
      senderId: 'mem-maya',
      body: '@Liam Yes please! Pick Thursday morning so someone is home.',
      messageType: 'user',
      replyToMessageId: 'msg-4',
      convertedTaskId: null,
      createdAtMs: baseTimeMs + 95000,
      hlcTimestamp: formatHlc({ wallMs: baseTimeMs + 95000, counter: 0, nodeId: 'dev-maya-01' }),
    },
    {
      id: 'msg-6',
      workspaceId: 'ws-couple',
      taskId: null,
      senderId: 'mem-maya',
      body: 'Saturday date picnic by the water? I dropped a note on Ideas!',
      messageType: 'user',
      replyToMessageId: null,
      convertedTaskId: null,
      createdAtMs: baseTimeMs + 105000,
      hlcTimestamp: formatHlc({ wallMs: baseTimeMs + 105000, counter: 0, nodeId: 'dev-maya-01' }),
    },
    {
      id: 'msg-7',
      workspaceId: 'ws-couple',
      taskId: null,
      senderId: 'mem-liam',
      body: 'Count me in! I will bring the warm sourdough and iced matcha.',
      messageType: 'user',
      replyToMessageId: 'msg-6',
      convertedTaskId: null,
      createdAtMs: baseTimeMs + 115000,
      hlcTimestamp: formatHlc({ wallMs: baseTimeMs + 115000, counter: 0, nodeId: 'dev-liam-02' }),
    },
    {
      id: 'msg-8',
      workspaceId: 'ws-trip',
      taskId: null,
      senderId: 'mem-sam',
      body: 'Cabin link is up! Drop your vote on the Ideas map before Friday night.',
      messageType: 'user',
      replyToMessageId: null,
      convertedTaskId: null,
      createdAtMs: baseTimeMs + 125000,
      hlcTimestamp: formatHlc({ wallMs: baseTimeMs + 125000, counter: 0, nodeId: 'dev-sam-03' }),
    },
    {
      id: 'msg-9',
      workspaceId: 'ws-trip',
      taskId: null,
      senderId: 'mem-liam',
      body: '@Maya who is bringing the speaker and portable grill?',
      messageType: 'user',
      replyToMessageId: 'msg-8',
      convertedTaskId: null,
      createdAtMs: baseTimeMs + 135000,
      hlcTimestamp: formatHlc({ wallMs: baseTimeMs + 135000, counter: 0, nodeId: 'dev-liam-02' }),
    },
  ];

  const peerA: PeerDatabaseState = {
    deviceId: 'dev-maya-01',
    deviceLabel: "Maya's Pixel 9",
    memberId: 'mem-maya',
    isOnline: true,
    currentHlc: initHlcA,
    lamportCounter: 1,
    workspaces: structuredClone(workspaces),
    members: structuredClone(members),
    stickyNotes: structuredClone(stickyNotes),
    votes: structuredClone(votes),
    tasks: structuredClone(tasks),
    chatMessages: structuredClone(chatMessages),
    outbox: [],
    processedEventIds: [],
  };

  const peerB: PeerDatabaseState = {
    deviceId: 'dev-liam-02',
    deviceLabel: "Liam's iPhone 16",
    memberId: 'mem-liam',
    isOnline: true,
    currentHlc: initHlcB,
    lamportCounter: 1,
    workspaces: structuredClone(workspaces),
    members: structuredClone(members),
    stickyNotes: structuredClone(stickyNotes),
    votes: structuredClone(votes),
    tasks: structuredClone(tasks),
    chatMessages: structuredClone(chatMessages),
    outbox: [],
    processedEventIds: [],
  };

  return { peerA, peerB };
}
