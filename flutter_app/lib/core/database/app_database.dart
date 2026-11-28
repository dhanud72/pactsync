import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'tables.dart';

part 'app_database.g.dart';

/// Thrown when a task attempts to enter `todo` or `doing` without single
/// ownership and a concrete deadline.
class TaskOwnershipException implements Exception {
  TaskOwnershipException(this.message);
  final String message;

  @override
  String toString() => 'TaskOwnershipException: $message';
}

@DriftDatabase(
  tables: [
    Workspaces,
    Members,
    StickyNotes,
    Votes,
    Tasks,
    ChatMessages,
    SyncOutbox,
    ProcessedSyncEvents,
  ],
)
class AppDatabase extends _$AppDatabase {
  AppDatabase([QueryExecutor? executor]) : super(executor ?? _openConnection());

  /// Constructor for deterministic in-memory SQLite unit tests.
  AppDatabase.forTesting(super.executor);

  @override
  int get schemaVersion => 1;

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (Migrator m) async {
          await m.createAll();
          await _createPerformanceIndexes();
        },
        beforeOpen: (OpeningDetails details) async {
          await customStatement('PRAGMA foreign_keys = ON;');
          await customStatement('PRAGMA journal_mode = WAL;');
        },
      );

  Future<void> _createPerformanceIndexes() async {
    await customStatement(
      'CREATE INDEX IF NOT EXISTS idx_members_workspace '
      'ON members (workspace_id);',
    );
    await customStatement(
      'CREATE INDEX IF NOT EXISTS idx_notes_workspace_updated '
      'ON sticky_notes (workspace_id, updated_at_ms);',
    );
    await customStatement(
      'CREATE INDEX IF NOT EXISTS idx_votes_session_member '
      'ON votes (workspace_id, session_id, member_id);',
    );
    await customStatement(
      'CREATE INDEX IF NOT EXISTS idx_tasks_workspace_status_due '
      'ON tasks (workspace_id, status, due_at_ms);',
    );
    await customStatement(
      'CREATE INDEX IF NOT EXISTS idx_chat_workspace_task_hlc '
      'ON chat_messages (workspace_id, task_id, hlc_timestamp);',
    );
    await customStatement(
      'CREATE INDEX IF NOT EXISTS idx_outbox_status_lamport '
      'ON sync_outbox (status, lamport_counter);',
    );
  }

  // ---------------------------------------------------------------------------
  // Reactive Drift Streams (Single Source of Truth for UI)
  // ---------------------------------------------------------------------------

  Stream<List<WorkspaceRow>> watchWorkspaces() {
    return (select(workspaces)
          ..orderBy([(t) => OrderingTerm.desc(t.updatedAtMs)]))
        .watch();
  }

  Stream<WorkspaceRow?> watchWorkspace(String workspaceId) {
    return (select(workspaces)..where((t) => t.id.equals(workspaceId)))
        .watchSingleOrNull();
  }

  Stream<List<MemberRow>> watchWorkspaceMembers(String workspaceId) {
    return (select(members)
          ..where((t) => t.workspaceId.equals(workspaceId))
          ..orderBy([(t) => OrderingTerm.asc(t.joinedAtMs)]))
        .watch();
  }

  Stream<List<StickyNoteRow>> watchStickyNotes(String workspaceId) {
    return (select(stickyNotes)
          ..where(
            (t) =>
                t.workspaceId.equals(workspaceId) &
                t.isArchived.equals(false),
          )
          ..orderBy([(t) => OrderingTerm.asc(t.createdAtMs)]))
        .watch();
  }

  Stream<List<VoteRow>> watchVotesForSession(
    String workspaceId,
    String sessionId,
  ) {
    return (select(votes)
          ..where(
            (t) =>
                t.workspaceId.equals(workspaceId) &
                t.sessionId.equals(sessionId),
          ))
        .watch();
  }

  Stream<List<TaskRow>> watchWorkspaceTasks(String workspaceId) {
    return (select(tasks)
          ..where((t) => t.workspaceId.equals(workspaceId))
          ..orderBy([
            (t) => OrderingTerm.asc(t.dueAtMs),
            (t) => OrderingTerm.asc(t.positionOrder),
          ]))
        .watch();
  }

  Stream<List<ChatMessageRow>> watchWorkspaceChat(String workspaceId) {
    return (select(chatMessages)
          ..where(
            (t) => t.workspaceId.equals(workspaceId) & t.taskId.isNull(),
          )
          ..orderBy([
            (t) => OrderingTerm.asc(t.hlcTimestamp),
            (t) => OrderingTerm.asc(t.createdAtMs),
          ]))
        .watch();
  }

  Stream<List<ChatMessageRow>> watchTaskComments(
    String workspaceId,
    String taskId,
  ) {
    return (select(chatMessages)
          ..where(
            (t) =>
                t.workspaceId.equals(workspaceId) & t.taskId.equals(taskId),
          )
          ..orderBy([
            (t) => OrderingTerm.asc(t.hlcTimestamp),
            (t) => OrderingTerm.asc(t.createdAtMs),
          ]))
        .watch();
  }

  Stream<int> watchPendingOutboxCount(String workspaceId) {
    final query = selectOnly(syncOutbox)
      ..addColumns([syncOutbox.id.count()])
      ..where(
        syncOutbox.workspaceId.equals(workspaceId) &
            syncOutbox.status.isNotIn([OutboxStatus.acked.wireValue]),
      );
    return query.watchSingle().map((row) => row.read(syncOutbox.id.count()) ?? 0);
  }

  // ---------------------------------------------------------------------------
  // Direct Query Helpers for Sync Engine & Background Evaluators
  // ---------------------------------------------------------------------------

  Future<int> getMaxLamportCounter() async {
    final maxCol = syncOutbox.lamportCounter.max();
    final row = await (selectOnly(syncOutbox)..addColumns([maxCol])).getSingle();
    return row.read(maxCol) ?? 0;
  }

  Future<bool> hasProcessedEvent(String eventId) async {
    final existing = await (select(processedSyncEvents)
          ..where((t) => t.eventId.equals(eventId)))
        .getSingleOrNull();
    return existing != null;
  }

  Future<void> markEventProcessed({
    required String eventId,
    required String workspaceId,
    required String hlcTimestamp,
    required int processedAtMs,
  }) async {
    await into(processedSyncEvents).insertOnConflictUpdate(
      ProcessedSyncEventsCompanion.insert(
        eventId: eventId,
        workspaceId: workspaceId,
        hlcTimestamp: hlcTimestamp,
        processedAtMs: processedAtMs,
      ),
    );
  }

  Future<List<SyncOutboxRow>> getDispatchableOutboxPackets({
    int limit = 50,
  }) {
    return (select(syncOutbox)
          ..where(
            (t) => t.status.isIn([
              OutboxStatus.pending.wireValue,
              OutboxStatus.failed.wireValue,
            ]),
          )
          ..orderBy([(t) => OrderingTerm.asc(t.lamportCounter)])
          ..limit(limit))
        .get();
  }

  Future<void> markOutboxStatus({
    required String eventId,
    required OutboxStatus status,
    required int nowMs,
    bool incrementRetry = false,
  }) async {
    final existing = await (select(syncOutbox)
          ..where((t) => t.eventId.equals(eventId)))
        .getSingleOrNull();
    if (existing == null) return;

    await (update(syncOutbox)..where((t) => t.eventId.equals(eventId))).write(
      SyncOutboxCompanion(
        status: Value(status.wireValue),
        lastAttemptAtMs: Value(nowMs),
        ackedAtMs: status == OutboxStatus.acked ? Value(nowMs) : const Value.absent(),
        retryCount: incrementRetry
            ? Value(existing.retryCount + 1)
            : const Value.absent(),
      ),
    );
  }

  Future<int> countMemberVotesInSession({
    required String workspaceId,
    required String sessionId,
    required String memberId,
  }) async {
    final countCol = votes.id.count();
    final row = await (selectOnly(votes)
          ..addColumns([countCol])
          ..where(
            votes.workspaceId.equals(workspaceId) &
                votes.sessionId.equals(sessionId) &
                votes.memberId.equals(memberId),
          ))
        .getSingle();
    return row.read(countCol) ?? 0;
  }

  /// Validates the Strict Ownership Rule before persisting task transitions.
  static void validateTaskOwnership({
    required TaskStatus targetStatus,
    required String? assigneeId,
    required int? dueAtMs,
  }) {
    if (!targetStatus.requiresOwnership) return;

    final hasAssignee = assigneeId != null && assigneeId.trim().isNotEmpty;
    final hasDueAt = dueAtMs != null && dueAtMs > 0;

    if (!hasAssignee || !hasDueAt) {
      throw TaskOwnershipException(
        'Cannot move task to "${targetStatus.wireValue}" without a single '
        'assigned member and a due date/time.',
      );
    }
  }
}

LazyDatabase _openConnection() {
  return LazyDatabase(() async {
    final dbFolder = await getApplicationDocumentsDirectory();
    final file = File(p.join(dbFolder.path, 'pactsync_local.sqlite'));
    return NativeDatabase.createInBackground(file);
  });
}
