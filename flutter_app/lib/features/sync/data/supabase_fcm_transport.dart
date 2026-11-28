import 'dart:async';
import 'dart:convert';

import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../domain/sync_event.dart';
import 'message_transport_service.dart';

/// Top-level background FCM entry point for Android/iOS wake-up packets.
///
/// Register in `main.dart` with:
/// `FirebaseMessaging.onBackgroundMessage(pactSyncFcmBackgroundHandler);`
@pragma('vm:entry-point')
Future<void> pactSyncFcmBackgroundHandler(RemoteMessage message) async {
  final event = SupabaseFcmTransportService.tryParseFcmSyncEvent(message);
  if (event != null) {
    // Background isolate can open local Drift [AppDatabase] and run
    // [SyncEngine.processIncomingPacket(event)] so updates apply before launch.
    return;
  }
}

/// Zero-cloud-DB ephemeral peer relay combining:
/// 1. **Supabase Realtime Broadcast** for sub-100ms live delta streaming in RAM
///    (zero Postgres tables, zero storage writes).
/// 2. **Firebase Cloud Messaging (FCM)** topic/data wake-ups so offline or
///    backgrounded phones merge incoming [SyncEvent] packets or flush outbox.
class SupabaseFcmTransportService implements MessageTransportService {
  SupabaseFcmTransportService({
    required SupabaseClient supabaseClient,
    FirebaseMessaging? firebaseMessaging,
    this.onWakeupFlushRequested,
    this.onSendFcmWakeup,
  })  : _supabase = supabaseClient,
        _fcm = firebaseMessaging;

  final SupabaseClient _supabase;
  final FirebaseMessaging? _fcm;

  /// Invoked when an FCM data ping requests an immediate outbox flush.
  final Future<void> Function(String workspaceId)? onWakeupFlushRequested;

  /// Optional peer wake-up hook (e.g., lightweight FCM topic push) fired
  /// asynchronously after live Broadcast dispatch.
  final Future<void> Function(SyncEvent event)? onSendFcmWakeup;

  final StreamController<TransportConnectionState> _stateController =
      StreamController<TransportConnectionState>.broadcast();
  final StreamController<SyncEvent> _incomingController =
      StreamController<SyncEvent>.broadcast();

  final Map<String, RealtimeChannel> _channelsByWorkspace =
      <String, RealtimeChannel>{};

  TransportConnectionState _currentState = TransportConnectionState.disconnected;
  StreamSubscription<RemoteMessage>? _fcmForegroundSub;
  StreamSubscription<RemoteMessage>? _fcmOpenedSub;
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

  /// Extracts a [SyncEvent] from an FCM [RemoteMessage.data] map if present.
  static SyncEvent? tryParseFcmSyncEvent(RemoteMessage message) {
    final data = message.data;
    if (data.isEmpty) return null;

    final rawEvent = data['syncEventJson'] ?? data['event'];
    if (rawEvent is String && rawEvent.isNotEmpty) {
      try {
        return SyncEvent.fromJsonString(rawEvent);
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  Future<String?> requestPermissionAndGetToken() async {
    final fcm = _fcm;
    if (fcm == null) return null;
    await fcm.requestPermission(alert: true, badge: true, sound: true);
    return fcm.getToken();
  }

  @override
  Future<void> connect({
    required String deviceId,
    required List<String> workspaceIds,
  }) async {
    if (_disposed) return;

    await _bindFcmStreams();

    if (workspaceIds.isEmpty) {
      _setState(TransportConnectionState.disconnected);
      return;
    }

    _setState(TransportConnectionState.connecting);
    for (final workspaceId in workspaceIds) {
      await subscribeWorkspace(workspaceId);
    }
  }

  Future<void> _bindFcmStreams() async {
    final fcm = _fcm;
    if (fcm == null) return;

    _fcmForegroundSub ??= FirebaseMessaging.onMessage.listen(_handleFcmMessage);
    _fcmOpenedSub ??=
        FirebaseMessaging.onMessageOpenedApp.listen(_handleFcmMessage);
  }

  void _handleFcmMessage(RemoteMessage message) {
    final event = tryParseFcmSyncEvent(message);
    if (event != null && !_incomingController.isClosed) {
      _incomingController.add(event);
      return;
    }

    final workspaceId = message.data['workspaceId'];
    if (workspaceId is String && workspaceId.isNotEmpty) {
      onWakeupFlushRequested?.call(workspaceId);
    }
  }

  @override
  Future<void> subscribeWorkspace(String workspaceId) async {
    if (_channelsByWorkspace.containsKey(workspaceId) || _disposed) return;

    // Ephemeral Broadcast channel only: no Postgres CDC, no cloud row storage.
    final channel = _supabase.channel(
      'pactsync:$workspaceId',
      opts: const RealtimeChannelConfig(self: false, ack: true),
    );

    channel.onBroadcast(
      event: 'sync_event',
      callback: (Map<String, dynamic> payload) {
        try {
          final rawEvent = payload['event'];
          final eventMap = rawEvent is Map<String, dynamic>
              ? rawEvent
              : (rawEvent is String
                  ? jsonDecode(rawEvent) as Map<String, dynamic>
                  : payload);

          final parsed = SyncEvent.fromJson(eventMap);
          if (!_incomingController.isClosed) {
            _incomingController.add(parsed);
          }
        } catch (_) {
          // Ignore malformed broadcast packets on ephemeral channel.
        }
      },
    );

    _channelsByWorkspace[workspaceId] = channel;

    channel.subscribe((RealtimeSubscribeStatus status, Object? error) {
      if (_disposed) return;
      if (status == RealtimeSubscribeStatus.subscribed) {
        _setState(TransportConnectionState.connected);
      } else if (status == RealtimeSubscribeStatus.closed ||
          status == RealtimeSubscribeStatus.channelError) {
        if (_channelsByWorkspace.length <= 1) {
          _setState(TransportConnectionState.disconnected);
        }
      }
    });

    // Subscribe device to workspace FCM topic for zero-DB background wake-ups.
    final fcm = _fcm;
    if (fcm != null) {
      final safeTopic =
          'pactsync_${workspaceId.replaceAll(RegExp(r"[^a-zA-Z0-9-_.~%]"), "_")}';
      unawaited(fcm.subscribeToTopic(safeTopic));
    }
  }

  @override
  Future<bool> publishPacket(SyncEvent event) async {
    var channel = _channelsByWorkspace[event.workspaceId];
    if (channel == null) {
      await subscribeWorkspace(event.workspaceId);
      channel = _channelsByWorkspace[event.workspaceId];
    }
    if (channel == null ||
        _currentState != TransportConnectionState.connected) {
      return false;
    }

    final response = await channel.sendBroadcastMessage(
      event: 'sync_event',
      payload: <String, dynamic>{
        'type': 'sync_event',
        'workspaceId': event.workspaceId,
        'event': event.toJson(),
      },
    );

    final accepted = response == ChannelResponse.ok;
    if (accepted && onSendFcmWakeup != null) {
      unawaited(onSendFcmWakeup!(event));
    }
    return accepted;
  }

  @override
  Future<void> disconnect() async {
    final channels = _channelsByWorkspace.values.toList();
    _channelsByWorkspace.clear();
    for (final channel in channels) {
      await _supabase.removeChannel(channel);
    }
    await _fcmForegroundSub?.cancel();
    _fcmForegroundSub = null;
    await _fcmOpenedSub?.cancel();
    _fcmOpenedSub = null;
    _setState(TransportConnectionState.disconnected);
  }

  Future<void> dispose() async {
    _disposed = true;
    await disconnect();
    await _stateController.close();
    await _incomingController.close();
  }
}
