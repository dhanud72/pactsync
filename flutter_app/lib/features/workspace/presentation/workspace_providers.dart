import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/tables.dart';
import '../../../core/providers/database_provider.dart';

/// Reactive stream of all locally stored workspaces.
final workspacesStreamProvider = StreamProvider<List<WorkspaceRow>>((ref) {
  return ref.watch(appDatabaseProvider).watchWorkspaces();
});

/// Reactive stream for a specific workspace's metadata and persona settings.
final workspaceDetailProvider =
    StreamProvider.family<WorkspaceRow?, String>((ref, workspaceId) {
  return ref.watch(appDatabaseProvider).watchWorkspace(workspaceId);
});

/// Reactive stream of members belonging to a workspace.
final workspaceMembersProvider =
    StreamProvider.family<List<MemberRow>, String>((ref, workspaceId) {
  return ref.watch(appDatabaseProvider).watchWorkspaceMembers(workspaceId);
});
