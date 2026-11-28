import 'dart:async';

import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/database/app_database.dart';
import '../../../core/providers/database_provider.dart';
import '../application/sync_engine.dart';
import '../data/message_transport_service.dart';
import '../data/supabase_fcm_transport.dart';
import '../data/websocket_transport.dart';
import '../domain/sync_event.dart';

const String _supabaseUrl = String.fromEnvironment('SUPABASE_URL');
const String _supabaseAnonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
const String _relayWsUrl = String.fromEnvironment('PACTSYNC_RELAY_URL');

/// In-memory loopback transport useful for offline-first tests and local
/// single-device simulation until a relay adapter (WebSocket or FCM/Supabase
/// Broadcast) is bound at bootstrap.
class LoopbackMessageTransport implements MessageTransportService {
  final _stateController =
      StreamController<TransportConnectionState>.broadcast();
  final _incomingController = StreamController<SyncEvent>.broadcast();

  TransportConnectionState _state = TransportConnectionState.disconnected;

  @override
  Stream<TransportConnectionState> get connectionState => _stateController.stream;

  @override
  TransportConnectionState get currentConnectionState => _state;

  @override
  Stream<SyncEvent> get incomingPackets => _incomingController.stream;

  @override
  Future<void> connect({
    required String deviceId,
    required List<String> workspaceIds,
  }) async {
    _state = TransportConnectionState.connected;
    _stateController.add(_state);
  }

  @override
  Future<void> disconnect() async {
    _state = TransportConnectionState.disconnected;
    _stateController.add(_state);
  }

  @override
  Future<bool> publishPacket(SyncEvent event) async {
    return _state == TransportConnectionState.connected;
  }

  @override
  Future<void> subscribeWorkspace(String workspaceId) async {}

  void injectRemotePacket(SyncEvent event) {
    _incomingController.add(event);
  }

  Future<void> dispose() async {
    await _stateController.close();
    await _incomingController.close();
  }
}

final messageTransportProvider = Provider<MessageTransportService>((ref) {
  if (_supabaseUrl.isNotEmpty && _supabaseAnonKey.isNotEmpty) {
    final transport = SupabaseFcmTransportService(
      supabaseClient: Supabase.instance.client,
      firebaseMessaging: FirebaseMessaging.instance,
    );
    ref.onDispose(transport.dispose);
    return transport;
  }

  if (_relayWsUrl.isNotEmpty) {
    final transport = WebSocketTransportService(
      serverBaseUri: Uri.parse(_relayWsUrl),
    );
    ref.onDispose(transport.dispose);
    return transport;
  }

  final transport = LoopbackMessageTransport();
  ref.onDispose(transport.dispose);
  return transport;
});

final syncEngineProvider = Provider<SyncEngine>((ref) {
  final db = ref.watch(appDatabaseProvider);
  final transport = ref.watch(messageTransportProvider);
  final deviceId = ref.watch(localDeviceIdProvider);
  final memberId = ref.watch(localMemberIdProvider);

  final engine = SyncEngine(
    db: db,
    transport: transport,
    localDeviceId: deviceId,
    localMemberId: memberId,
  );
  engine.initialize();
  ref.onDispose(engine.dispose);
  return engine;
});

final pendingOutboxCountProvider =
    StreamProvider.family<int, String>((ref, workspaceId) {
  final db = ref.watch(appDatabaseProvider);
  return db.watchPendingOutboxCount(workspaceId);
});

final transportConnectionProvider =
    StreamProvider<TransportConnectionState>((ref) {
  final transport = ref.watch(messageTransportProvider);
  return transport.connectionState;
});
