import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../database/app_database.dart';

/// Singleton Drift SQLite database provider (Local Single Source of Truth).
final appDatabaseProvider = Provider<AppDatabase>((ref) {
  final db = AppDatabase();
  ref.onDispose(db.close);
  return db;
});

/// Persistent local device identifier used for HLC tie-breaking.
final localDeviceIdProvider = Provider<String>((ref) {
  throw UnimplementedError('Override localDeviceIdProvider at app bootstrap.');
});

/// Active member identifier bound to this device.
final localMemberIdProvider = Provider<String>((ref) {
  throw UnimplementedError('Override localMemberIdProvider at app bootstrap.');
});
