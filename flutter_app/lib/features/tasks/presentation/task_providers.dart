import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/tables.dart';
import '../../../core/providers/database_provider.dart';

/// Reactive stream of all tasks in a workspace, ordered by deadline & order.
final workspaceTasksProvider =
    StreamProvider.family<List<TaskRow>, String>((ref, workspaceId) {
  return ref.watch(appDatabaseProvider).watchWorkspaceTasks(workspaceId);
});
