import 'package:drift/drift.dart';

/// Supported notification personas for workspace accountability reminders.
enum NotificationPersona {
  warmSupportive('warm_supportive'),
  startupHustle('startup_hustle'),
  savageRoast('savage_roast');

  const NotificationPersona(this.wireValue);
  final String wireValue;

  static NotificationPersona fromWire(String value) {
    return NotificationPersona.values.firstWhere(
      (e) => e.wireValue == value,
      orElse: () => NotificationPersona.warmSupportive,
    );
  }
}

/// Default execution view mode per workspace.
enum BoardViewMode {
  simpleList('simple_list'),
  kanban('kanban');

  const BoardViewMode(this.wireValue);
  final String wireValue;

  static BoardViewMode fromWire(String value) {
    return BoardViewMode.values.firstWhere(
      (e) => e.wireValue == value,
      orElse: () => BoardViewMode.simpleList,
    );
  }
}

/// Task lifecycle states across both Simple List and Kanban views.
enum TaskStatus {
  backlog('backlog'),
  todo('todo'),
  doing('doing'),
  stuck('stuck'),
  done('done');

  const TaskStatus(this.wireValue);
  final String wireValue;

  bool get requiresOwnership =>
      this == TaskStatus.todo || this == TaskStatus.doing;

  static TaskStatus fromWire(String value) {
    return TaskStatus.values.firstWhere(
      (e) => e.wireValue == value,
      orElse: () => TaskStatus.backlog,
    );
  }
}

/// Message classification inside workspace & task chat streams.
enum ChatMessageType {
  user('user'),
  systemAccountability('system_accountability'),
  nudge('nudge');

  const ChatMessageType(this.wireValue);
  final String wireValue;

  static ChatMessageType fromWire(String value) {
    return ChatMessageType.values.firstWhere(
      (e) => e.wireValue == value,
      orElse: () => ChatMessageType.user,
    );
  }
}

/// Delivery lifecycle for outbound delta packets stored in SQLite.
enum OutboxStatus {
  pending('pending'),
  inFlight('in_flight'),
  acked('acked'),
  failed('failed');

  const OutboxStatus(this.wireValue);
  final String wireValue;

  static OutboxStatus fromWire(String value) {
    return OutboxStatus.values.firstWhere(
      (e) => e.wireValue == value,
      orElse: () => OutboxStatus.pending,
    );
  }
}

/// Isolated group workspace (e.g., "Startup Squad", "Family & Home").
@DataClassName('WorkspaceRow')
class Workspaces extends Table {
  TextColumn get id => text()();
  TextColumn get name => text().withLength(min: 1, max: 120)();
  TextColumn get inviteSecretKey => text()();
  TextColumn get notificationPersona => text().withDefault(
        Constant(NotificationPersona.warmSupportive.wireValue),
      )();
  TextColumn get defaultBoardMode => text().withDefault(
        Constant(BoardViewMode.simpleList.wireValue),
      )();
  TextColumn get createdByMemberId => text()();
  IntColumn get createdAtMs => integer()();
  IntColumn get updatedAtMs => integer()();
  TextColumn get hlcTimestamp => text()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Member identity and device binding within a workspace.
@DataClassName('MemberRow')
class Members extends Table {
  TextColumn get id => text()();
  TextColumn get workspaceId =>
      text().references(Workspaces, #id, onDelete: KeyAction.cascade)();
  TextColumn get displayName => text().withLength(min: 1, max: 80)();
  TextColumn get avatarColorHex => text().withDefault(const Constant('#2563EB'))();
  TextColumn get deviceId => text()();
  TextColumn get role => text().withDefault(const Constant('member'))();
  IntColumn get joinedAtMs => integer()();
  TextColumn get hlcTimestamp => text()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Infinite whiteboard sticky note with optional offline voice dump audio clip.
@DataClassName('StickyNoteRow')
class StickyNotes extends Table {
  TextColumn get id => text()();
  TextColumn get workspaceId =>
      text().references(Workspaces, #id, onDelete: KeyAction.cascade)();
  TextColumn get authorId => text()();
  TextColumn get content => text()();
  TextColumn get colorHex => text().withDefault(const Constant('#FEF08A'))();
  RealColumn get posX => real().withDefault(const Constant(0.0))();
  RealColumn get posY => real().withDefault(const Constant(0.0))();
  TextColumn get clusterId => text().nullable()();
  TextColumn get audioLocalPath => text().nullable()();
  IntColumn get audioDurationMs => integer().nullable()();
  TextColumn get promotedTaskId => text().nullable()();
  BoolColumn get isArchived => boolean().withDefault(const Constant(false))();
  IntColumn get createdAtMs => integer()();
  IntColumn get updatedAtMs => integer()();
  TextColumn get positionHlc => text()();
  TextColumn get contentHlc => text()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Append-only dot-voting records (3 tokens per member per voting session).
@DataClassName('VoteRow')
class Votes extends Table {
  TextColumn get id => text()();
  TextColumn get workspaceId =>
      text().references(Workspaces, #id, onDelete: KeyAction.cascade)();
  TextColumn get stickyNoteId =>
      text().references(StickyNotes, #id, onDelete: KeyAction.cascade)();
  TextColumn get memberId => text()();
  TextColumn get sessionId => text()();
  IntColumn get createdAtMs => integer()();
  TextColumn get hlcTimestamp => text()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Actionable task with per-field HLC columns for deterministic LWW merging.
@DataClassName('TaskRow')
class Tasks extends Table {
  TextColumn get id => text()();
  TextColumn get workspaceId =>
      text().references(Workspaces, #id, onDelete: KeyAction.cascade)();
  TextColumn get title => text().withLength(min: 1, max: 240)();
  TextColumn get description => text().withDefault(const Constant(''))();
  TextColumn get status =>
      text().withDefault(Constant(TaskStatus.backlog.wireValue))();
  TextColumn get assigneeId => text().nullable()();
  IntColumn get dueAtMs => integer().nullable()();
  TextColumn get sourceNoteId => text().nullable()();
  TextColumn get sourceChatMessageId => text().nullable()();
  IntColumn get positionOrder => integer().withDefault(const Constant(0))();
  BoolColumn get isOverdueFlagged =>
      boolean().withDefault(const Constant(false))();
  IntColumn get overdueNotifiedAtMs => integer().nullable()();
  IntColumn get stagnationNotifiedAtMs => integer().nullable()();
  TextColumn get createdByMemberId => text()();
  IntColumn get createdAtMs => integer()();
  IntColumn get updatedAtMs => integer()();

  // Per-field Hybrid Logical Clocks for deterministic field-level LWW merge.
  TextColumn get titleHlc => text()();
  TextColumn get descriptionHlc => text()();
  TextColumn get statusHlc => text()();
  TextColumn get assigneeHlc => text()();
  TextColumn get dueAtHlc => text()();
  TextColumn get overdueHlc => text()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Append-only workspace chat room and task-scoped mini comment threads.
@DataClassName('ChatMessageRow')
class ChatMessages extends Table {
  TextColumn get id => text()();
  TextColumn get workspaceId =>
      text().references(Workspaces, #id, onDelete: KeyAction.cascade)();
  TextColumn get taskId => text().nullable()();
  TextColumn get senderId => text()();
  TextColumn get body => text()();
  TextColumn get messageType =>
      text().withDefault(Constant(ChatMessageType.user.wireValue))();
  TextColumn get replyToMessageId => text().nullable()();
  TextColumn get convertedTaskId => text().nullable()();
  IntColumn get createdAtMs => integer()();
  TextColumn get hlcTimestamp => text()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Persistent offline queue of outbound SyncEvent JSON delta packets.
@DataClassName('SyncOutboxRow')
class SyncOutbox extends Table {
  TextColumn get id => text()();
  TextColumn get workspaceId => text()();
  TextColumn get eventId => text().unique()();
  TextColumn get eventType => text()();
  TextColumn get entityType => text()();
  TextColumn get entityId => text()();
  TextColumn get payloadJson => text()();
  TextColumn get hlcTimestamp => text()();
  IntColumn get lamportCounter => integer()();
  TextColumn get status =>
      text().withDefault(Constant(OutboxStatus.pending.wireValue))();
  IntColumn get retryCount => integer().withDefault(const Constant(0))();
  IntColumn get createdAtMs => integer()();
  IntColumn get lastAttemptAtMs => integer().nullable()();
  IntColumn get ackedAtMs => integer().nullable()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Idempotency log of incoming SyncEvent IDs already applied to local SQLite.
@DataClassName('ProcessedSyncEventRow')
class ProcessedSyncEvents extends Table {
  TextColumn get eventId => text()();
  TextColumn get workspaceId => text()();
  TextColumn get hlcTimestamp => text()();
  IntColumn get processedAtMs => integer()();

  @override
  Set<Column<Object>> get primaryKey => {eventId};
}
