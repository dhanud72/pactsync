import 'dart:convert';

import 'hlc.dart';

/// Versioned event types emitted by local mutations and passed over
/// [MessageTransportService].
enum SyncEventType {
  workspaceUpserted('workspace.upserted'),
  memberJoined('member.joined'),
  stickyNoteCreated('sticky_note.created'),
  stickyNoteMoved('sticky_note.moved'),
  stickyNoteEdited('sticky_note.edited'),
  stickyNoteArchived('sticky_note.archived'),
  voteCast('vote.cast'),
  taskCreated('task.created'),
  taskFieldsUpdated('task.fields_updated'),
  chatMessageSent('chat_message.sent'),
  taskNudgeSent('task.nudge_sent');

  const SyncEventType(this.wireValue);
  final String wireValue;

  static SyncEventType fromWire(String value) {
    return SyncEventType.values.firstWhere(
      (e) => e.wireValue == value,
      orElse: () => throw FormatException('Unknown SyncEventType: "$value"'),
    );
  }
}

enum SyncEntityType {
  workspace('workspace'),
  member('member'),
  stickyNote('sticky_note'),
  vote('vote'),
  task('task'),
  chatMessage('chat_message');

  const SyncEntityType(this.wireValue);
  final String wireValue;

  static SyncEntityType fromWire(String value) {
    return SyncEntityType.values.firstWhere(
      (e) => e.wireValue == value,
      orElse: () => throw FormatException('Unknown SyncEntityType: "$value"'),
    );
  }
}

/// Immutable, versioned JSON delta packet exchanged directly between peers.
class SyncEvent {
  const SyncEvent({
    required this.schemaVersion,
    required this.eventId,
    required this.workspaceId,
    required this.senderId,
    required this.deviceId,
    required this.eventType,
    required this.entityType,
    required this.entityId,
    required this.lamportCounter,
    required this.hlcTimestamp,
    required this.createdAtMs,
    required this.payload,
  });

  static const int currentSchemaVersion = 1;

  final int schemaVersion;
  final String eventId;
  final String workspaceId;
  final String senderId;
  final String deviceId;
  final SyncEventType eventType;
  final SyncEntityType entityType;
  final String entityId;
  final int lamportCounter;
  final HlcTimestamp hlcTimestamp;
  final int createdAtMs;
  final Map<String, dynamic> payload;

  Map<String, dynamic> toJson() {
    return <String, dynamic>{
      'schemaVersion': schemaVersion,
      'eventId': eventId,
      'workspaceId': workspaceId,
      'senderId': senderId,
      'deviceId': deviceId,
      'eventType': eventType.wireValue,
      'entityType': entityType.wireValue,
      'entityId': entityId,
      'lamportCounter': lamportCounter,
      'hlcTimestamp': hlcTimestamp.toString(),
      'createdAtMs': createdAtMs,
      'payload': payload,
    };
  }

  String toJsonString() => jsonEncode(toJson());

  factory SyncEvent.fromJson(Map<String, dynamic> json) {
    final version = (json['schemaVersion'] as num?)?.toInt() ?? 1;
    if (version > currentSchemaVersion) {
      throw FormatException('Unsupported SyncEvent schemaVersion: $version');
    }

    final rawPayload = json['payload'];
    if (rawPayload is! Map<String, dynamic>) {
      throw const FormatException('SyncEvent payload must be a JSON object');
    }

    return SyncEvent(
      schemaVersion: version,
      eventId: _requireString(json, 'eventId'),
      workspaceId: _requireString(json, 'workspaceId'),
      senderId: _requireString(json, 'senderId'),
      deviceId: _requireString(json, 'deviceId'),
      eventType: SyncEventType.fromWire(_requireString(json, 'eventType')),
      entityType: SyncEntityType.fromWire(_requireString(json, 'entityType')),
      entityId: _requireString(json, 'entityId'),
      lamportCounter: (json['lamportCounter'] as num).toInt(),
      hlcTimestamp: HlcTimestamp.parse(_requireString(json, 'hlcTimestamp')),
      createdAtMs: (json['createdAtMs'] as num).toInt(),
      payload: Map<String, dynamic>.from(rawPayload),
    );
  }

  factory SyncEvent.fromJsonString(String raw) {
    final decoded = jsonDecode(raw);
    if (decoded is! Map<String, dynamic>) {
      throw const FormatException('SyncEvent JSON must decode to an object');
    }
    return SyncEvent.fromJson(decoded);
  }

  static String _requireString(Map<String, dynamic> json, String key) {
    final value = json[key];
    if (value is! String || value.isEmpty) {
      throw FormatException('Missing or invalid string field "$key"');
    }
    return value;
  }
}
