import 'dart:async';
import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:uuid/uuid.dart';

import '../../../core/database/app_database.dart';
import '../../../core/database/tables.dart';
import '../data/message_transport_service.dart';
import '../domain/hlc.dart';
import '../domain/sync_event.dart';

/// Deterministic, offline-first Sync Engine built on top of Drift (SQLite).
///
/// - Local mutations commit atomically to SQLite AND append a [SyncOutbox] row
///   within the same database transaction.
/// - Conflict resolution uses:
///   - **Field-level Last-Write-Wins (LWW)** for mutable task & note properties
///     using [HlcTimestamp] comparisons.
///   - **Append-only set merging** (idempotent by deterministic UUID) for
///     sticky note creation, dot-votes (max 3 per member/session), and chat.
class SyncEngine {
  SyncEngine({
    required AppDatabase db,
    required MessageTransportService transport,
    required String localDeviceId,
    required String localMemberId,
    DateTime Function()? clock,
    Uuid? uuid,
  })  : _db = db,
        _transport = transport,
        _localDeviceId = localDeviceId,
        _localMemberId = localMemberId,
        _clock = clock ?? DateTime.now,
        _uuid = uuid ?? const Uuid(),
        _currentHlc = HlcTimestamp.zero(localDeviceId);

  final AppDatabase _db;
  final MessageTransportService _transport;
  final String _localDeviceId;
  final String _localMemberId;
  final DateTime Function() _clock;
  final Uuid _uuid;

  HlcTimestamp _currentHlc;
  int _lamportCounter = 0;
  bool _isFlushing = false;
  bool _initialized = false;

  StreamSubscription<SyncEvent>? _incomingSub;
  StreamSubscription<TransportConnectionState>? _connectionSub;

  /// Restores Lamport counter from SQLite outbox and binds transport streams.
  Future<void> initialize() async {
    if (_initialized) return;
    _lamportCounter = await _db.getMaxLamportCounter();
    _currentHlc = HlcTimestamp(
      wallMs: _clock().millisecondsSinceEpoch,
      counter: 0,
      nodeId: _localDeviceId,
    );

    _incomingSub = _transport.incomingPackets.listen((event) async {
      await processIncomingPacket(event);
    });

    _connectionSub = _transport.connectionState.listen((state) async {
      if (state == TransportConnectionState.connected) {
        await flushOutbox();
      }
    });

    _initialized = true;
  }

  Future<void> dispose() async {
    await _incomingSub?.cancel();
    await _connectionSub?.cancel();
  }

  HlcTimestamp _nextLocalHlc() {
    final nowMs = _clock().millisecondsSinceEpoch;
    _currentHlc = HlcTimestamp.tickLocal(
      current: _currentHlc,
      physicalNowMs: nowMs,
      localNodeId: _localDeviceId,
    );
    _lamportCounter += 1;
    return _currentHlc;
  }

  // ---------------------------------------------------------------------------
  // Local Mutation Producers (Commit to Drift + Enqueue Delta Packet)
  // ---------------------------------------------------------------------------

  Future<WorkspaceRow> createWorkspace({
    required String name,
    required String inviteSecretKey,
    NotificationPersona persona = NotificationPersona.warmSupportive,
    BoardViewMode defaultBoardMode = BoardViewMode.simpleList,
    required String creatorDisplayName,
    String creatorColorHex = '#2563EB',
  }) async {
    final workspaceId = _uuid.v4();
    final nowMs = _clock().millisecondsSinceEpoch;
    final hlc = _nextLocalHlc();
    final hlcStr = hlc.toString();

    final workspaceCompanion = WorkspacesCompanion.insert(
      id: workspaceId,
      name: name.trim(),
      inviteSecretKey: inviteSecretKey,
      notificationPersona: Value(persona.wireValue),
      defaultBoardMode: Value(defaultBoardMode.wireValue),
      createdByMemberId: _localMemberId,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
      hlcTimestamp: hlcStr,
    );

    final memberCompanion = MembersCompanion.insert(
      id: _localMemberId,
      workspaceId: workspaceId,
      displayName: creatorDisplayName.trim(),
      avatarColorHex: Value(creatorColorHex),
      deviceId: _localDeviceId,
      role: const Value('owner'),
      joinedAtMs: nowMs,
      hlcTimestamp: hlcStr,
    );

    final workspaceEvent = _buildEvent(
      workspaceId: workspaceId,
      eventType: SyncEventType.workspaceUpserted,
      entityType: SyncEntityType.workspace,
      entityId: workspaceId,
      hlc: hlc,
      createdAtMs: nowMs,
      payload: {
        'id': workspaceId,
        'name': name.trim(),
        'inviteSecretKey': inviteSecretKey,
        'notificationPersona': persona.wireValue,
        'defaultBoardMode': defaultBoardMode.wireValue,
        'createdByMemberId': _localMemberId,
        'createdAtMs': nowMs,
        'updatedAtMs': nowMs,
      },
    );

    final memberHlc = _nextLocalHlc();
    final memberEvent = _buildEvent(
      workspaceId: workspaceId,
      eventType: SyncEventType.memberJoined,
      entityType: SyncEntityType.member,
      entityId: _localMemberId,
      hlc: memberHlc,
      createdAtMs: nowMs,
      payload: {
        'id': _localMemberId,
        'workspaceId': workspaceId,
        'displayName': creatorDisplayName.trim(),
        'avatarColorHex': creatorColorHex,
        'deviceId': _localDeviceId,
        'role': 'owner',
        'joinedAtMs': nowMs,
      },
    );

    await _db.transaction(() async {
      await _db.into(_db.workspaces).insert(workspaceCompanion);
      await _db.into(_db.members).insert(memberCompanion);
      await _enqueueEventLocked(workspaceEvent);
      await _enqueueEventLocked(memberEvent);
    });

    unawaited(flushOutbox());
    return (_db.select(_db.workspaces)..where((t) => t.id.equals(workspaceId)))
        .getSingle();
  }

  Future<StickyNoteRow> createStickyNote({
    required String workspaceId,
    required String content,
    required double posX,
    required double posY,
    String colorHex = '#FEF08A',
    String? clusterId,
    String? audioLocalPath,
    int? audioDurationMs,
  }) async {
    final noteId = _uuid.v4();
    final nowMs = _clock().millisecondsSinceEpoch;
    final hlc = _nextLocalHlc();
    final hlcStr = hlc.toString();

    final companion = StickyNotesCompanion.insert(
      id: noteId,
      workspaceId: workspaceId,
      authorId: _localMemberId,
      content: content.trim(),
      colorHex: Value(colorHex),
      posX: Value(posX),
      posY: Value(posY),
      clusterId: Value(clusterId),
      audioLocalPath: Value(audioLocalPath),
      audioDurationMs: Value(audioDurationMs),
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
      positionHlc: hlcStr,
      contentHlc: hlcStr,
    );

    final event = _buildEvent(
      workspaceId: workspaceId,
      eventType: SyncEventType.stickyNoteCreated,
      entityType: SyncEntityType.stickyNote,
      entityId: noteId,
      hlc: hlc,
      createdAtMs: nowMs,
      payload: {
        'id': noteId,
        'workspaceId': workspaceId,
        'authorId': _localMemberId,
        'content': content.trim(),
        'colorHex': colorHex,
        'posX': posX,
        'posY': posY,
        'clusterId': clusterId,
        'audioDurationMs': audioDurationMs,
        'createdAtMs': nowMs,
        'updatedAtMs': nowMs,
      },
    );

    await _db.transaction(() async {
      await _db.into(_db.stickyNotes).insert(companion);
      await _enqueueEventLocked(event);
    });

    unawaited(flushOutbox());
    return (_db.select(_db.stickyNotes)..where((t) => t.id.equals(noteId)))
        .getSingle();
  }

  Future<void> moveStickyNote({
    required String workspaceId,
    required String noteId,
    required double posX,
    required double posY,
    String? clusterId,
  }) async {
    final nowMs = _clock().millisecondsSinceEpoch;
    final hlc = _nextLocalHlc();
    final hlcStr = hlc.toString();

    final event = _buildEvent(
      workspaceId: workspaceId,
      eventType: SyncEventType.stickyNoteMoved,
      entityType: SyncEntityType.stickyNote,
      entityId: noteId,
      hlc: hlc,
      createdAtMs: nowMs,
      payload: {
        'posX': posX,
        'posY': posY,
        'clusterId': clusterId,
        'updatedAtMs': nowMs,
      },
    );

    await _db.transaction(() async {
      await (_db.update(_db.stickyNotes)..where((t) => t.id.equals(noteId)))
          .write(
        StickyNotesCompanion(
          posX: Value(posX),
          posY: Value(posY),
          clusterId: Value(clusterId),
          updatedAtMs: Value(nowMs),
          positionHlc: Value(hlcStr),
        ),
      );
      await _enqueueEventLocked(event);
    });

    unawaited(flushOutbox());
  }

  /// Appends a dot-vote token if the member has not exceeded 3 votes in [sessionId].
  Future<bool> castDotVote({
    required String workspaceId,
    required String stickyNoteId,
    required String sessionId,
  }) async {
    final usedVotes = await _db.countMemberVotesInSession(
      workspaceId: workspaceId,
      sessionId: sessionId,
      memberId: _localMemberId,
    );
    if (usedVotes >= 3) {
      return false;
    }

    final voteId = '${sessionId}_${stickyNoteId}_${_localMemberId}_$usedVotes';
    final nowMs = _clock().millisecondsSinceEpoch;
    final hlc = _nextLocalHlc();

    final event = _buildEvent(
      workspaceId: workspaceId,
      eventType: SyncEventType.voteCast,
      entityType: SyncEntityType.vote,
      entityId: voteId,
      hlc: hlc,
      createdAtMs: nowMs,
      payload: {
        'id': voteId,
        'workspaceId': workspaceId,
        'stickyNoteId': stickyNoteId,
        'memberId': _localMemberId,
        'sessionId': sessionId,
        'createdAtMs': nowMs,
      },
    );

    await _db.transaction(() async {
      await _db.into(_db.votes).insert(
            VotesCompanion.insert(
              id: voteId,
              workspaceId: workspaceId,
              stickyNoteId: stickyNoteId,
              memberId: _localMemberId,
              sessionId: sessionId,
              createdAtMs: nowMs,
              hlcTimestamp: hlc.toString(),
            ),
            mode: InsertMode.insertOrIgnore,
          );
      await _enqueueEventLocked(event);
    });

    unawaited(flushOutbox());
    return true;
  }

  Future<TaskRow> createTask({
    required String workspaceId,
    required String title,
    String description = '',
    TaskStatus initialStatus = TaskStatus.backlog,
    String? assigneeId,
    int? dueAtMs,
    String? sourceNoteId,
    String? sourceChatMessageId,
  }) async {
    AppDatabase.validateTaskOwnership(
      targetStatus: initialStatus,
      assigneeId: assigneeId,
      dueAtMs: dueAtMs,
    );

    final taskId = _uuid.v4();
    final nowMs = _clock().millisecondsSinceEpoch;
    final hlc = _nextLocalHlc();
    final hlcStr = hlc.toString();

    final companion = TasksCompanion.insert(
      id: taskId,
      workspaceId: workspaceId,
      title: title.trim(),
      description: Value(description.trim()),
      status: Value(initialStatus.wireValue),
      assigneeId: Value(assigneeId),
      dueAtMs: Value(dueAtMs),
      sourceNoteId: Value(sourceNoteId),
      sourceChatMessageId: Value(sourceChatMessageId),
      createdByMemberId: _localMemberId,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
      titleHlc: hlcStr,
      descriptionHlc: hlcStr,
      statusHlc: hlcStr,
      assigneeHlc: hlcStr,
      dueAtHlc: hlcStr,
      overdueHlc: hlcStr,
    );

    final event = _buildEvent(
      workspaceId: workspaceId,
      eventType: SyncEventType.taskCreated,
      entityType: SyncEntityType.task,
      entityId: taskId,
      hlc: hlc,
      createdAtMs: nowMs,
      payload: {
        'id': taskId,
        'workspaceId': workspaceId,
        'title': title.trim(),
        'description': description.trim(),
        'status': initialStatus.wireValue,
        'assigneeId': assigneeId,
        'dueAtMs': dueAtMs,
        'sourceNoteId': sourceNoteId,
        'sourceChatMessageId': sourceChatMessageId,
        'createdByMemberId': _localMemberId,
        'createdAtMs': nowMs,
        'updatedAtMs': nowMs,
      },
    );

    await _db.transaction(() async {
      await _db.into(_db.tasks).insert(companion);
      if (sourceNoteId != null) {
        await (_db.update(_db.stickyNotes)
              ..where((t) => t.id.equals(sourceNoteId)))
            .write(StickyNotesCompanion(promotedTaskId: Value(taskId)));
      }
      if (sourceChatMessageId != null) {
        await (_db.update(_db.chatMessages)
              ..where((t) => t.id.equals(sourceChatMessageId)))
            .write(ChatMessagesCompanion(convertedTaskId: Value(taskId)));
      }
      await _enqueueEventLocked(event);
    });

    unawaited(flushOutbox());
    return (_db.select(_db.tasks)..where((t) => t.id.equals(taskId))).getSingle();
  }

  /// Updates one or more fields on an existing task while enforcing the Strict
  /// Ownership Rule and stamping changed fields with the new HLC.
  Future<void> updateTaskFields({
    required String workspaceId,
    required String taskId,
    String? title,
    String? description,
    TaskStatus? status,
    String? assigneeId,
    bool clearAssignee = false,
    int? dueAtMs,
    bool clearDueAt = false,
    bool? isOverdueFlagged,
  }) async {
    final existing = await (_db.select(_db.tasks)
          ..where((t) => t.id.equals(taskId)))
        .getSingle();

    final effectiveStatus =
        status ?? TaskStatus.fromWire(existing.status);
    final effectiveAssignee =
        clearAssignee ? null : (assigneeId ?? existing.assigneeId);
    final effectiveDueAt =
        clearDueAt ? null : (dueAtMs ?? existing.dueAtMs);

    AppDatabase.validateTaskOwnership(
      targetStatus: effectiveStatus,
      assigneeId: effectiveAssignee,
      dueAtMs: effectiveDueAt,
    );

    final nowMs = _clock().millisecondsSinceEpoch;
    final hlc = _nextLocalHlc();
    final hlcStr = hlc.toString();

    final fieldsPayload = <String, dynamic>{};
    if (title != null) {
      fieldsPayload['title'] = {'value': title.trim(), 'hlc': hlcStr};
    }
    if (description != null) {
      fieldsPayload['description'] = {'value': description.trim(), 'hlc': hlcStr};
    }
    if (status != null) {
      fieldsPayload['status'] = {'value': status.wireValue, 'hlc': hlcStr};
    }
    if (assigneeId != null || clearAssignee) {
      fieldsPayload['assigneeId'] = {'value': effectiveAssignee, 'hlc': hlcStr};
    }
    if (dueAtMs != null || clearDueAt) {
      fieldsPayload['dueAtMs'] = {'value': effectiveDueAt, 'hlc': hlcStr};
    }
    if (isOverdueFlagged != null) {
      fieldsPayload['isOverdueFlagged'] = {
        'value': isOverdueFlagged,
        'hlc': hlcStr,
      };
    }

    if (fieldsPayload.isEmpty) return;

    final event = _buildEvent(
      workspaceId: workspaceId,
      eventType: SyncEventType.taskFieldsUpdated,
      entityType: SyncEntityType.task,
      entityId: taskId,
      hlc: hlc,
      createdAtMs: nowMs,
      payload: {
        'fields': fieldsPayload,
        'updatedAtMs': nowMs,
      },
    );

    await _db.transaction(() async {
      await (_db.update(_db.tasks)..where((t) => t.id.equals(taskId))).write(
        TasksCompanion(
          title: title != null ? Value(title.trim()) : const Value.absent(),
          titleHlc: title != null ? Value(hlcStr) : const Value.absent(),
          description: description != null
              ? Value(description.trim())
              : const Value.absent(),
          descriptionHlc:
              description != null ? Value(hlcStr) : const Value.absent(),
          status:
              status != null ? Value(status.wireValue) : const Value.absent(),
          statusHlc: status != null ? Value(hlcStr) : const Value.absent(),
          assigneeId: (assigneeId != null || clearAssignee)
              ? Value(effectiveAssignee)
              : const Value.absent(),
          assigneeHlc: (assigneeId != null || clearAssignee)
              ? Value(hlcStr)
              : const Value.absent(),
          dueAtMs: (dueAtMs != null || clearDueAt)
              ? Value(effectiveDueAt)
              : const Value.absent(),
          dueAtHlc: (dueAtMs != null || clearDueAt)
              ? Value(hlcStr)
              : const Value.absent(),
          isOverdueFlagged: isOverdueFlagged != null
              ? Value(isOverdueFlagged)
              : const Value.absent(),
          overdueHlc:
              isOverdueFlagged != null ? Value(hlcStr) : const Value.absent(),
          updatedAtMs: Value(nowMs),
        ),
      );
      await _enqueueEventLocked(event);
    });

    unawaited(flushOutbox());
  }

  Future<ChatMessageRow> sendChatMessage({
    required String workspaceId,
    required String body,
    String? taskId,
    ChatMessageType messageType = ChatMessageType.user,
    String? replyToMessageId,
  }) async {
    final msgId = _uuid.v4();
    final nowMs = _clock().millisecondsSinceEpoch;
    final hlc = _nextLocalHlc();
    final hlcStr = hlc.toString();

    final event = _buildEvent(
      workspaceId: workspaceId,
      eventType: SyncEventType.chatMessageSent,
      entityType: SyncEntityType.chatMessage,
      entityId: msgId,
      hlc: hlc,
      createdAtMs: nowMs,
      payload: {
        'id': msgId,
        'workspaceId': workspaceId,
        'taskId': taskId,
        'senderId': _localMemberId,
        'body': body.trim(),
        'messageType': messageType.wireValue,
        'replyToMessageId': replyToMessageId,
        'createdAtMs': nowMs,
      },
    );

    await _db.transaction(() async {
      await _db.into(_db.chatMessages).insert(
            ChatMessagesCompanion.insert(
              id: msgId,
              workspaceId: workspaceId,
              taskId: Value(taskId),
              senderId: _localMemberId,
              body: body.trim(),
              messageType: Value(messageType.wireValue),
              replyToMessageId: Value(replyToMessageId),
              createdAtMs: nowMs,
              hlcTimestamp: hlcStr,
            ),
          );
      await _enqueueEventLocked(event);
    });

    unawaited(flushOutbox());
    return (_db.select(_db.chatMessages)..where((t) => t.id.equals(msgId)))
        .getSingle();
  }

  // ---------------------------------------------------------------------------
  // Outbox Flushing & Deterministic Remote Packet Merging
  // ---------------------------------------------------------------------------

  Future<void> flushOutbox() async {
    if (_isFlushing) return;
    if (_transport.currentConnectionState !=
        TransportConnectionState.connected) {
      return;
    }

    _isFlushing = true;
    try {
      final packets = await _db.getDispatchableOutboxPackets();
      for (final row in packets) {
        final nowMs = _clock().millisecondsSinceEpoch;
        await _db.markOutboxStatus(
          eventId: row.eventId,
          status: OutboxStatus.inFlight,
          nowMs: nowMs,
        );

        final event = SyncEvent(
          schemaVersion: SyncEvent.currentSchemaVersion,
          eventId: row.eventId,
          workspaceId: row.workspaceId,
          senderId: _localMemberId,
          deviceId: _localDeviceId,
          eventType: SyncEventType.fromWire(row.eventType),
          entityType: SyncEntityType.fromWire(row.entityType),
          entityId: row.entityId,
          lamportCounter: row.lamportCounter,
          hlcTimestamp: HlcTimestamp.parse(row.hlcTimestamp),
          createdAtMs: row.createdAtMs,
          payload:
              Map<String, dynamic>.from(jsonDecode(row.payloadJson) as Map),
        );

        try {
          final acked = await _transport.publishPacket(event);
          await _db.markOutboxStatus(
            eventId: row.eventId,
            status: acked ? OutboxStatus.acked : OutboxStatus.failed,
            nowMs: _clock().millisecondsSinceEpoch,
            incrementRetry: !acked,
          );
        } catch (_) {
          await _db.markOutboxStatus(
            eventId: row.eventId,
            status: OutboxStatus.failed,
            nowMs: _clock().millisecondsSinceEpoch,
            incrementRetry: true,
          );
        }
      }
    } finally {
      _isFlushing = false;
    }
  }

  /// Deterministically merges a remote [SyncEvent] into local Drift SQLite.
  /// Returns `true` if applied, `false` if deduplicated as already processed.
  Future<bool> processIncomingPacket(SyncEvent event) async {
    if (event.deviceId == _localDeviceId) {
      return false;
    }

    final alreadyProcessed = await _db.hasProcessedEvent(event.eventId);
    if (alreadyProcessed) {
      return false;
    }

    final nowMs = _clock().millisecondsSinceEpoch;
    _currentHlc = HlcTimestamp.receiveRemote(
      current: _currentHlc,
      remote: event.hlcTimestamp,
      physicalNowMs: nowMs,
      localNodeId: _localDeviceId,
    );

    await _db.transaction(() async {
      switch (event.eventType) {
        case SyncEventType.workspaceUpserted:
          await _mergeWorkspace(event);
        case SyncEventType.memberJoined:
          await _mergeMember(event);
        case SyncEventType.stickyNoteCreated:
          await _mergeStickyNoteCreated(event);
        case SyncEventType.stickyNoteMoved:
          await _mergeStickyNoteMoved(event);
        case SyncEventType.stickyNoteEdited:
          await _mergeStickyNoteEdited(event);
        case SyncEventType.stickyNoteArchived:
          await _mergeStickyNoteArchived(event);
        case SyncEventType.voteCast:
          await _mergeVoteCast(event);
        case SyncEventType.taskCreated:
          await _mergeTaskCreated(event);
        case SyncEventType.taskFieldsUpdated:
          await _mergeTaskFieldsUpdated(event);
        case SyncEventType.chatMessageSent:
          await _mergeChatMessageSent(event);
        case SyncEventType.taskNudgeSent:
          await _mergeTaskNudge(event);
      }

      await _db.markEventProcessed(
        eventId: event.eventId,
        workspaceId: event.workspaceId,
        hlcTimestamp: event.hlcTimestamp.toString(),
        processedAtMs: nowMs,
      );
    });

    return true;
  }

  Future<void> _mergeWorkspace(SyncEvent event) async {
    final p = event.payload;
    final existing = await (_db.select(_db.workspaces)
          ..where((t) => t.id.equals(event.entityId)))
        .getSingleOrNull();

    if (existing == null) {
      await _db.into(_db.workspaces).insert(
            WorkspacesCompanion.insert(
              id: event.entityId,
              name: p['name'] as String,
              inviteSecretKey: p['inviteSecretKey'] as String,
              notificationPersona:
                  Value(p['notificationPersona'] as String),
              defaultBoardMode: Value(p['defaultBoardMode'] as String),
              createdByMemberId: p['createdByMemberId'] as String,
              createdAtMs: (p['createdAtMs'] as num).toInt(),
              updatedAtMs: (p['updatedAtMs'] as num).toInt(),
              hlcTimestamp: event.hlcTimestamp.toString(),
            ),
          );
      return;
    }

    final existingHlc = HlcTimestamp.parse(existing.hlcTimestamp);
    if (event.hlcTimestamp > existingHlc) {
      await (_db.update(_db.workspaces)
            ..where((t) => t.id.equals(event.entityId)))
          .write(
        WorkspacesCompanion(
          name: Value(p['name'] as String),
          notificationPersona: Value(p['notificationPersona'] as String),
          defaultBoardMode: Value(p['defaultBoardMode'] as String),
          updatedAtMs: Value((p['updatedAtMs'] as num).toInt()),
          hlcTimestamp: Value(event.hlcTimestamp.toString()),
        ),
      );
    }
  }

  Future<void> _mergeMember(SyncEvent event) async {
    final p = event.payload;
    await _db.into(_db.members).insert(
          MembersCompanion.insert(
            id: event.entityId,
            workspaceId: event.workspaceId,
            displayName: p['displayName'] as String,
            avatarColorHex: Value(p['avatarColorHex'] as String? ?? '#2563EB'),
            deviceId: p['deviceId'] as String,
            role: Value(p['role'] as String? ?? 'member'),
            joinedAtMs: (p['joinedAtMs'] as num).toInt(),
            hlcTimestamp: event.hlcTimestamp.toString(),
          ),
          mode: InsertMode.insertOrIgnore,
        );
  }

  Future<void> _mergeStickyNoteCreated(SyncEvent event) async {
    final p = event.payload;
    final hlcStr = event.hlcTimestamp.toString();
    await _db.into(_db.stickyNotes).insert(
          StickyNotesCompanion.insert(
            id: event.entityId,
            workspaceId: event.workspaceId,
            authorId: p['authorId'] as String,
            content: p['content'] as String,
            colorHex: Value(p['colorHex'] as String? ?? '#FEF08A'),
            posX: Value((p['posX'] as num).toDouble()),
            posY: Value((p['posY'] as num).toDouble()),
            clusterId: Value(p['clusterId'] as String?),
            audioDurationMs: Value((p['audioDurationMs'] as num?)?.toInt()),
            createdAtMs: (p['createdAtMs'] as num).toInt(),
            updatedAtMs: (p['updatedAtMs'] as num).toInt(),
            positionHlc: hlcStr,
            contentHlc: hlcStr,
          ),
          mode: InsertMode.insertOrIgnore,
        );
  }

  Future<void> _mergeStickyNoteMoved(SyncEvent event) async {
    final existing = await (_db.select(_db.stickyNotes)
          ..where((t) => t.id.equals(event.entityId)))
        .getSingleOrNull();
    if (existing == null) return;

    final existingHlc = HlcTimestamp.parse(existing.positionHlc);
    if (event.hlcTimestamp > existingHlc) {
      final p = event.payload;
      await (_db.update(_db.stickyNotes)
            ..where((t) => t.id.equals(event.entityId)))
          .write(
        StickyNotesCompanion(
          posX: Value((p['posX'] as num).toDouble()),
          posY: Value((p['posY'] as num).toDouble()),
          clusterId: Value(p['clusterId'] as String?),
          updatedAtMs: Value((p['updatedAtMs'] as num).toInt()),
          positionHlc: Value(event.hlcTimestamp.toString()),
        ),
      );
    }
  }

  Future<void> _mergeStickyNoteEdited(SyncEvent event) async {
    final existing = await (_db.select(_db.stickyNotes)
          ..where((t) => t.id.equals(event.entityId)))
        .getSingleOrNull();
    if (existing == null) return;

    final existingHlc = HlcTimestamp.parse(existing.contentHlc);
    if (event.hlcTimestamp > existingHlc) {
      final p = event.payload;
      await (_db.update(_db.stickyNotes)
            ..where((t) => t.id.equals(event.entityId)))
          .write(
        StickyNotesCompanion(
          content: Value(p['content'] as String),
          colorHex: Value(p['colorHex'] as String? ?? existing.colorHex),
          updatedAtMs: Value((p['updatedAtMs'] as num).toInt()),
          contentHlc: Value(event.hlcTimestamp.toString()),
        ),
      );
    }
  }

  Future<void> _mergeStickyNoteArchived(SyncEvent event) async {
    final existing = await (_db.select(_db.stickyNotes)
          ..where((t) => t.id.equals(event.entityId)))
        .getSingleOrNull();
    if (existing == null) return;

    final existingHlc = HlcTimestamp.parse(existing.contentHlc);
    if (event.hlcTimestamp > existingHlc) {
      await (_db.update(_db.stickyNotes)
            ..where((t) => t.id.equals(event.entityId)))
          .write(
        StickyNotesCompanion(
          isArchived: const Value(true),
          contentHlc: Value(event.hlcTimestamp.toString()),
        ),
      );
    }
  }

  /// Append-only set merge for dot-votes, capped at 3 votes per member/session.
  Future<void> _mergeVoteCast(SyncEvent event) async {
    final p = event.payload;
    final sessionId = p['sessionId'] as String;
    final memberId = p['memberId'] as String;
    final count = await _db.countMemberVotesInSession(
      workspaceId: event.workspaceId,
      sessionId: sessionId,
      memberId: memberId,
    );
    if (count >= 3) return;

    await _db.into(_db.votes).insert(
          VotesCompanion.insert(
            id: event.entityId,
            workspaceId: event.workspaceId,
            stickyNoteId: p['stickyNoteId'] as String,
            memberId: memberId,
            sessionId: sessionId,
            createdAtMs: (p['createdAtMs'] as num).toInt(),
            hlcTimestamp: event.hlcTimestamp.toString(),
          ),
          mode: InsertMode.insertOrIgnore,
        );
  }

  Future<void> _mergeTaskCreated(SyncEvent event) async {
    final p = event.payload;
    final hlcStr = event.hlcTimestamp.toString();
    await _db.into(_db.tasks).insert(
          TasksCompanion.insert(
            id: event.entityId,
            workspaceId: event.workspaceId,
            title: p['title'] as String,
            description: Value(p['description'] as String? ?? ''),
            status: Value(p['status'] as String? ?? TaskStatus.backlog.wireValue),
            assigneeId: Value(p['assigneeId'] as String?),
            dueAtMs: Value((p['dueAtMs'] as num?)?.toInt()),
            sourceNoteId: Value(p['sourceNoteId'] as String?),
            sourceChatMessageId: Value(p['sourceChatMessageId'] as String?),
            createdByMemberId: p['createdByMemberId'] as String,
            createdAtMs: (p['createdAtMs'] as num).toInt(),
            updatedAtMs: (p['updatedAtMs'] as num).toInt(),
            titleHlc: hlcStr,
            descriptionHlc: hlcStr,
            statusHlc: hlcStr,
            assigneeHlc: hlcStr,
            dueAtHlc: hlcStr,
            overdueHlc: hlcStr,
          ),
          mode: InsertMode.insertOrIgnore,
        );
    final sourceMsgId = p['sourceChatMessageId'] as String?;
    if (sourceMsgId != null) {
      await (_db.update(_db.chatMessages)
            ..where((t) => t.id.equals(sourceMsgId)))
          .write(ChatMessagesCompanion(convertedTaskId: Value(event.entityId)));
    }
  }

  /// Deterministic field-level Last-Write-Wins (LWW) merge for task mutations.
  /// Concurrent edits to different fields (e.g., Peer A edits `dueAtMs` while
  /// Peer B edits `description`) preserve BOTH changes without overwriting.
  Future<void> _mergeTaskFieldsUpdated(SyncEvent event) async {
    final existing = await (_db.select(_db.tasks)
          ..where((t) => t.id.equals(event.entityId)))
        .getSingleOrNull();
    if (existing == null) return;

    final fields = event.payload['fields'] as Map<String, dynamic>? ?? {};
    var nextTitle = existing.title;
    var nextTitleHlc = existing.titleHlc;
    var nextDesc = existing.description;
    var nextDescHlc = existing.descriptionHlc;
    var nextStatus = existing.status;
    var nextStatusHlc = existing.statusHlc;
    var nextAssignee = existing.assigneeId;
    var nextAssigneeHlc = existing.assigneeHlc;
    var nextDueAt = existing.dueAtMs;
    var nextDueAtHlc = existing.dueAtHlc;
    var nextOverdue = existing.isOverdueFlagged;
    var nextOverdueHlc = existing.overdueHlc;

    if (fields['title'] is Map<String, dynamic>) {
      final f = fields['title'] as Map<String, dynamic>;
      final incomingHlc = HlcTimestamp.parse(f['hlc'] as String);
      if (incomingHlc > HlcTimestamp.parse(nextTitleHlc)) {
        nextTitle = f['value'] as String;
        nextTitleHlc = incomingHlc.toString();
      }
    }

    if (fields['description'] is Map<String, dynamic>) {
      final f = fields['description'] as Map<String, dynamic>;
      final incomingHlc = HlcTimestamp.parse(f['hlc'] as String);
      if (incomingHlc > HlcTimestamp.parse(nextDescHlc)) {
        nextDesc = f['value'] as String;
        nextDescHlc = incomingHlc.toString();
      }
    }

    if (fields['status'] is Map<String, dynamic>) {
      final f = fields['status'] as Map<String, dynamic>;
      final incomingHlc = HlcTimestamp.parse(f['hlc'] as String);
      if (incomingHlc > HlcTimestamp.parse(nextStatusHlc)) {
        nextStatus = f['value'] as String;
        nextStatusHlc = incomingHlc.toString();
      }
    }

    if (fields['assigneeId'] is Map<String, dynamic>) {
      final f = fields['assigneeId'] as Map<String, dynamic>;
      final incomingHlc = HlcTimestamp.parse(f['hlc'] as String);
      if (incomingHlc > HlcTimestamp.parse(nextAssigneeHlc)) {
        nextAssignee = f['value'] as String?;
        nextAssigneeHlc = incomingHlc.toString();
      }
    }

    if (fields['dueAtMs'] is Map<String, dynamic>) {
      final f = fields['dueAtMs'] as Map<String, dynamic>;
      final incomingHlc = HlcTimestamp.parse(f['hlc'] as String);
      if (incomingHlc > HlcTimestamp.parse(nextDueAtHlc)) {
        nextDueAt = (f['value'] as num?)?.toInt();
        nextDueAtHlc = incomingHlc.toString();
      }
    }

    if (fields['isOverdueFlagged'] is Map<String, dynamic>) {
      final f = fields['isOverdueFlagged'] as Map<String, dynamic>;
      final incomingHlc = HlcTimestamp.parse(f['hlc'] as String);
      if (incomingHlc > HlcTimestamp.parse(nextOverdueHlc)) {
        nextOverdue = f['value'] as bool;
        nextOverdueHlc = incomingHlc.toString();
      }
    }

    // Safety invariant: if concurrent edits leave a task in `todo` or `doing`
    // without complete ownership, downgrade status safely to `backlog` while
    // retaining whatever assignee/deadline won.
    final resolvedStatus = TaskStatus.fromWire(nextStatus);
    if (resolvedStatus.requiresOwnership &&
        (nextAssignee == null || nextAssignee.isEmpty || nextDueAt == null)) {
      nextStatus = TaskStatus.backlog.wireValue;
    }

    await (_db.update(_db.tasks)..where((t) => t.id.equals(event.entityId)))
        .write(
      TasksCompanion(
        title: Value(nextTitle),
        titleHlc: Value(nextTitleHlc),
        description: Value(nextDesc),
        descriptionHlc: Value(nextDescHlc),
        status: Value(nextStatus),
        statusHlc: Value(nextStatusHlc),
        assigneeId: Value(nextAssignee),
        assigneeHlc: Value(nextAssigneeHlc),
        dueAtMs: Value(nextDueAt),
        dueAtHlc: Value(nextDueAtHlc),
        isOverdueFlagged: Value(nextOverdue),
        overdueHlc: Value(nextOverdueHlc),
        updatedAtMs: Value(
          (event.payload['updatedAtMs'] as num?)?.toInt() ??
              _clock().millisecondsSinceEpoch,
        ),
      ),
    );
  }

  Future<void> _mergeChatMessageSent(SyncEvent event) async {
    final p = event.payload;
    await _db.into(_db.chatMessages).insert(
          ChatMessagesCompanion.insert(
            id: event.entityId,
            workspaceId: event.workspaceId,
            taskId: Value(p['taskId'] as String?),
            senderId: p['senderId'] as String,
            body: p['body'] as String,
            messageType: Value(
              p['messageType'] as String? ?? ChatMessageType.user.wireValue,
            ),
            replyToMessageId: Value(p['replyToMessageId'] as String?),
            createdAtMs: (p['createdAtMs'] as num).toInt(),
            hlcTimestamp: event.hlcTimestamp.toString(),
          ),
          mode: InsertMode.insertOrIgnore,
        );
  }

  Future<void> _mergeTaskNudge(SyncEvent event) async {
    final p = event.payload;
    final nudgeMsgId = 'nudge_${event.eventId}';
    await _db.into(_db.chatMessages).insert(
          ChatMessagesCompanion.insert(
            id: nudgeMsgId,
            workspaceId: event.workspaceId,
            taskId: Value(event.entityId),
            senderId: event.senderId,
            body: p['message'] as String,
            messageType: Value(ChatMessageType.nudge.wireValue),
            createdAtMs: event.createdAtMs,
            hlcTimestamp: event.hlcTimestamp.toString(),
          ),
          mode: InsertMode.insertOrIgnore,
        );
  }

  // ---------------------------------------------------------------------------
  // Internal Helpers
  // ---------------------------------------------------------------------------

  SyncEvent _buildEvent({
    required String workspaceId,
    required SyncEventType eventType,
    required SyncEntityType entityType,
    required String entityId,
    required HlcTimestamp hlc,
    required int createdAtMs,
    required Map<String, dynamic> payload,
  }) {
    return SyncEvent(
      schemaVersion: SyncEvent.currentSchemaVersion,
      eventId: _uuid.v4(),
      workspaceId: workspaceId,
      senderId: _localMemberId,
      deviceId: _localDeviceId,
      eventType: eventType,
      entityType: entityType,
      entityId: entityId,
      lamportCounter: _lamportCounter,
      hlcTimestamp: hlc,
      createdAtMs: createdAtMs,
      payload: payload,
    );
  }

  Future<void> _enqueueEventLocked(SyncEvent event) async {
    await _db.into(_db.syncOutbox).insert(
          SyncOutboxCompanion.insert(
            id: _uuid.v4(),
            workspaceId: event.workspaceId,
            eventId: event.eventId,
            eventType: event.eventType.wireValue,
            entityType: event.entityType.wireValue,
            entityId: event.entityId,
            payloadJson: jsonEncode(event.payload),
            hlcTimestamp: event.hlcTimestamp.toString(),
            lamportCounter: event.lamportCounter,
            status: Value(OutboxStatus.pending.wireValue),
            createdAtMs: event.createdAtMs,
          ),
        );
  }
}
