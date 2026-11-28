import 'dart:async';
import 'dart:convert';
import 'dart:io';

import '../domain/sync_event.dart';
import 'message_transport_service.dart';

/// Concrete ephemeral WebSocket relay transport implementing
/// [MessageTransportService] against the zero-cloud-DB `/ws` broadcast server.
class WebSocketTransportService implements MessageTransportService {
  WebSocketTransportService({required this.serverBaseUri});

  final Uri serverBaseUri;

  final StreamController<TransportConnectionState> _stateController =
      StreamController<TransportConnectionState>.broadcast();
  final StreamController<SyncEvent> _incomingController =
      StreamController<SyncEvent>.broadcast();

  TransportConnectionState _currentState = TransportConnectionState.disconnected;
  final Map<String, WebSocket> _socketsByWorkspace = <String, WebSocket>{};
  String? _deviceId;
  bool _disposed = false;

  @override
  Stream<TransportConnectionState> get connectionState => _stateController.stream;

  @override
  TransportConnectionState get currentConnectionState => _currentState;

  @override
  Stream<SyncEvent> get incomingPackets => _incomingController.stream;

  void _setState(TransportConnectionState next) {
    if (_currentState == next || _disposed) return;
    _currentState = next;
    _stateController.add(next);
  }

  Uri _buildWorkspaceSocketUri(String workspaceId) {
    final scheme = serverBaseUri.scheme == 'https' ? 'wss' : 'ws';
    return serverBaseUri.replace(
      scheme: scheme,
      path: '/ws',
      queryParameters: <String, String>{
        'workspaceId': workspaceId,
        'deviceId': _deviceId ?? 'flutter-device',
        'memberId': _deviceId ?? 'flutter-member',
        'displayName': 'Squad Member',
      },
    );
  }

  @override
  Future<void> connect({
    required String deviceId,
    required List<String> workspaceIds,
  }) async {
    _deviceId = deviceId;
    if (workspaceIds.isEmpty) {
      _setState(TransportConnectionState.disconnected);
      return;
    }
    _setState(TransportConnectionState.connecting);
    for (final wsId in workspaceIds) {
      await subscribeWorkspace(wsId);
    }
  }

  @override
  Future<void> subscribeWorkspace(String workspaceId) async {
    if (_socketsByWorkspace.containsKey(workspaceId) || _disposed) return;
    try {
      final uri = _buildWorkspaceSocketUri(workspaceId);
      final socket = await WebSocket.connect(uri.toString());
      _socketsByWorkspace[workspaceId] = socket;
      _setState(TransportConnectionState.connected);

      socket.listen(
        (dynamic raw) {
          if (raw is! String) return;
          try {
            final decoded = jsonDecode(raw) as Map<String, dynamic>;
            if (decoded['type'] == 'sync_event' &&
                decoded['event'] is Map<String, dynamic>) {
              final event = SyncEvent.fromJson(
                decoded['event'] as Map<String, dynamic>,
              );
              if (!_incomingController.isClosed) {
                _incomingController.add(event);
              }
            }
          } catch (_) {
            // Ignore malformed envelopes without crashing the listener
          }
        },
        onDone: () {
          _socketsByWorkspace.remove(workspaceId);
          if (_socketsByWorkspace.isEmpty) {
            _setState(TransportConnectionState.disconnected);
          }
        },
        onError: (_) {
          _socketsByWorkspace.remove(workspaceId);
          if (_socketsByWorkspace.isEmpty) {
            _setState(TransportConnectionState.disconnected);
          }
        },
      );
    } catch (_) {
      if (_socketsByWorkspace.isEmpty) {
        _setState(TransportConnectionState.disconnected);
      }
    }
  }

  @override
  Future<bool> publishPacket(SyncEvent event) async {
    var socket = _socketsByWorkspace[event.workspaceId];
    if (socket == null) {
      await subscribeWorkspace(event.workspaceId);
      socket = _socketsByWorkspace[event.workspaceId];
    }
    if (socket == null || socket.readyState != WebSocket.open) {
      return false;
    }

    socket.add(
      jsonEncode(<String, dynamic>{
        'type': 'sync_event',
        'event': event.toJson(),
      }),
    );
    return true;
  }

  @override
  Future<void> disconnect() async {
    final sockets = _socketsByWorkspace.values.toList();
    _socketsByWorkspace.clear();
    for (final socket in sockets) {
      await socket.close();
    }
    _setState(TransportConnectionState.disconnected);
  }

  Future<void> dispose() async {
    _disposed = true;
    await disconnect();
    await _stateController.close();
    await _incomingController.close();
  }
}
