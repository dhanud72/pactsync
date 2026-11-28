import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/tables.dart';
import '../../../core/providers/database_provider.dart';

/// Reactive stream of workspace-wide chat room messages ordered by HLC.
final workspaceChatProvider =
    StreamProvider.family<List<ChatMessageRow>, String>((ref, workspaceId) {
  return ref.watch(appDatabaseProvider).watchWorkspaceChat(workspaceId);
});

typedef TaskThreadKey = ({String workspaceId, String taskId});

/// Reactive stream of per-task mini comment threads ordered by HLC.
final taskCommentsProvider =
    StreamProvider.family<List<ChatMessageRow>, TaskThreadKey>((ref, key) {
  return ref
      .watch(appDatabaseProvider)
      .watchTaskComments(key.workspaceId, key.taskId);
});
