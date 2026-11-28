export type NotificationPersona = 'warm_supportive' | 'startup_hustle' | 'savage_roast';
export type BoardViewMode = 'simple_list' | 'kanban';
export type TaskStatus = 'backlog' | 'todo' | 'doing' | 'stuck' | 'done';
export type ChatMessageType = 'user' | 'system_accountability' | 'nudge';
export type OutboxStatus = 'pending' | 'in_flight' | 'acked' | 'failed';

export type SyncEventType =
  | 'workspace.upserted'
  | 'member.joined'
  | 'sticky_note.created'
  | 'sticky_note.moved'
  | 'sticky_note.edited'
  | 'sticky_note.archived'
  | 'vote.cast'
  | 'task.created'
  | 'task.fields_updated'
  | 'task.deleted'
  | 'chat_message.sent'
  | 'task.nudge_sent';

export type SyncEntityType =
  | 'workspace'
  | 'member'
  | 'sticky_note'
  | 'vote'
  | 'task'
  | 'chat_message';

export interface WorkspaceRow {
  id: string;
  name: string;
  inviteSecretKey: string;
  notificationPersona: NotificationPersona;
  defaultBoardMode: BoardViewMode;
  createdByMemberId: string;
  createdAtMs: number;
  updatedAtMs: number;
  hlcTimestamp: string;
}

export interface MemberRow {
  id: string;
  workspaceId: string;
  displayName: string;
  avatarColorHex: string;
  deviceId: string;
  role: 'owner' | 'member';
  joinedAtMs: number;
  hlcTimestamp: string;
}

export interface StickyNoteRow {
  id: string;
  workspaceId: string;
  authorId: string;
  content: string;
  colorHex: string;
  posX: number;
  posY: number;
  clusterId: string | null;
  audioDurationMs: number | null;
  audioDataUrl?: string | null;
  promotedTaskId: string | null;
  isArchived: boolean;
  createdAtMs: number;
  updatedAtMs: number;
  positionHlc: string;
  contentHlc: string;
}

export interface VoteRow {
  id: string;
  workspaceId: string;
  stickyNoteId: string;
  memberId: string;
  sessionId: string;
  createdAtMs: number;
  hlcTimestamp: string;
}

export interface TaskRow {
  id: string;
  workspaceId: string;
  title: string;
  description: string;
  status: TaskStatus;
  assigneeId: string | null;
  dueAtMs: number | null;
  sourceNoteId: string | null;
  sourceChatMessageId: string | null;
  positionOrder: number;
  isOverdueFlagged: boolean;
  createdByMemberId: string;
  createdAtMs: number;
  updatedAtMs: number;
  titleHlc: string;
  descriptionHlc: string;
  statusHlc: string;
  assigneeHlc: string;
  dueAtHlc: string;
  overdueHlc: string;
}

export interface ChatMessageRow {
  id: string;
  workspaceId: string;
  taskId: string | null;
  senderId: string;
  body: string;
  messageType: ChatMessageType;
  replyToMessageId: string | null;
  convertedTaskId: string | null;
  createdAtMs: number;
  hlcTimestamp: string;
}

export interface SyncEvent {
  schemaVersion: number;
  eventId: string;
  workspaceId: string;
  senderId: string;
  deviceId: string;
  eventType: SyncEventType;
  entityType: SyncEntityType;
  entityId: string;
  lamportCounter: number;
  hlcTimestamp: string;
  createdAtMs: number;
  payload: Record<string, unknown>;
}

export interface OutboxEntry {
  id: string;
  event: SyncEvent;
  status: OutboxStatus;
  retryCount: number;
  ackedAtMs: number | null;
}

export interface ConflictLogEntry {
  id: string;
  timestampMs: number;
  receiverDeviceId: string;
  senderDeviceId: string;
  eventId: string;
  eventType: SyncEventType;
  entityId: string;
  resolution: 'applied' | 'deduplicated' | 'lww_won' | 'lww_discarded' | 'set_merged';
  detail: string;
}

export interface PeerDatabaseState {
  deviceId: string;
  deviceLabel: string;
  memberId: string;
  isOnline: boolean;
  currentHlc: string;
  lamportCounter: number;
  workspaces: WorkspaceRow[];
  members: MemberRow[];
  stickyNotes: StickyNoteRow[];
  votes: VoteRow[];
  tasks: TaskRow[];
  chatMessages: ChatMessageRow[];
  outbox: OutboxEntry[];
  processedEventIds: string[];
}
