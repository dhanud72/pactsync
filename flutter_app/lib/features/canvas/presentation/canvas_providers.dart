import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/tables.dart';
import '../../../core/providers/database_provider.dart';

/// Reactive stream of active sticky notes on the infinite canvas.
final stickyNotesProvider =
    StreamProvider.family<List<StickyNoteRow>, String>((ref, workspaceId) {
  return ref.watch(appDatabaseProvider).watchStickyNotes(workspaceId);
});

typedef VoteSessionKey = ({String workspaceId, String sessionId});

/// Reactive stream of dot-vote tokens cast during a voting session.
final sessionVotesProvider =
    StreamProvider.family<List<VoteRow>, VoteSessionKey>((ref, key) {
  return ref
      .watch(appDatabaseProvider)
      .watchVotesForSession(key.workspaceId, key.sessionId);
});
