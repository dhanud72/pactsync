import '../domain/sync_event.dart';

enum TransportConnectionState {
  disconnected,
  connecting,
  connected,
}

/// Abstract ephemeral message relay contract.
///
/// Concrete implementations (Supabase Realtime Broadcast, FCM data messages,
/// or WebSocket rooms) pass JSON packets ONLY—never storing boards or tasks
/// in a cloud database.
abstract class MessageTransportService {
  Stream<TransportConnectionState> get connectionState;
  TransportConnectionState get currentConnectionState;

  /// Stream of incoming delta packets pushed from peers in subscribed workspaces.
  Stream<SyncEvent> get incomingPackets;

  Future<void> connect({
    required String deviceId,
    required List<String> workspaceIds,
  });

  Future<void> subscribeWorkspace(String workspaceId);

  Future<void> disconnect();

  /// Publishes a single SyncEvent delta packet to workspace peers.
  /// Returns `true` when the relay acknowledges broadcast acceptance.
  Future<bool> publishPacket(SyncEvent event);
}
