import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/database/tables.dart';
import '../../../../core/providers/database_provider.dart';
import '../../../sync/presentation/sync_providers.dart';
import '../../../workspace/presentation/workspace_providers.dart';
import '../chat_providers.dart';

/// Opens a modal bottom sheet displaying the per-task mini comment thread.
Future<void> showTaskCommentsSheet({
  required BuildContext context,
  required String workspaceId,
  required TaskRow task,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (ctx) => TaskCommentsSheet(
      workspaceId: workspaceId,
      task: task,
    ),
  );
}

class TaskCommentsSheet extends ConsumerStatefulWidget {
  const TaskCommentsSheet({
    super.key,
    required this.workspaceId,
    required this.task,
  });

  final String workspaceId;
  final TaskRow task;

  @override
  ConsumerState<TaskCommentsSheet> createState() => _TaskCommentsSheetState();
}

class _TaskCommentsSheetState extends ConsumerState<TaskCommentsSheet> {
  final TextEditingController _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _sendComment() async {
    final text = _controller.text.trim();
    if (text.isEmpty) return;
    _controller.clear();

    await ref.read(syncEngineProvider).sendChatMessage(
          workspaceId: widget.workspaceId,
          taskId: widget.task.id,
          body: text,
        );
  }

  @override
  Widget build(BuildContext context) {
    final commentsAsync = ref.watch(
      taskCommentsProvider(
        (workspaceId: widget.workspaceId, taskId: widget.task.id),
      ),
    );
    final membersAsync =
        ref.watch(workspaceMembersProvider(widget.workspaceId));
    final localMemberId = ref.watch(localMemberIdProvider);
    final membersById = {
      for (final m in (membersAsync.valueOrNull ?? const <MemberRow>[]))
        m.id: m,
    };

    return Padding(
      padding: EdgeInsets.fromLTRB(
        16,
        0,
        16,
        MediaQuery.of(context).viewInsets.bottom + 16,
      ),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.62,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.task.title,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 4),
            Text(
              'Task comments sync offline via delta packets',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
            ),
            const Divider(height: 20),
            Expanded(
              child: commentsAsync.when(
                loading: () =>
                    const Center(child: CircularProgressIndicator.adaptive()),
                error: (err, _) =>
                    Center(child: Text('Could not load comments: $err')),
                data: (comments) {
                  if (comments.isEmpty) {
                    return const Center(
                      child: Text(
                        'No comments yet. Ask a quick question or share progress.',
                      ),
                    );
                  }
                  return ListView.separated(
                    itemCount: comments.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (ctx, index) {
                      final msg = comments[index];
                      final isMine = msg.senderId == localMemberId;
                      final senderName = isMine
                          ? 'You'
                          : (membersById[msg.senderId]?.displayName ??
                              'Member');
                      return Align(
                        alignment: isMine
                            ? Alignment.centerRight
                            : Alignment.centerLeft,
                        child: Container(
                          constraints: const BoxConstraints(maxWidth: 290),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                          decoration: BoxDecoration(
                            color: isMine
                                ? Theme.of(context).colorScheme.primary
                                : Theme.of(context)
                                    .colorScheme
                                    .surfaceContainerHighest,
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                senderName,
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w700,
                                  color: isMine
                                      ? Colors.white70
                                      : Theme.of(context)
                                          .colorScheme
                                          .onSurfaceVariant,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                msg.body,
                                style: TextStyle(
                                  color: isMine
                                      ? Colors.white
                                      : Theme.of(context).colorScheme.onSurface,
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  );
                },
              ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _controller,
                    textInputAction: TextInputAction.send,
                    onSubmitted: (_) => _sendComment(),
                    decoration: InputDecoration(
                      hintText: 'Comment on this task...',
                      filled: true,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(20),
                        borderSide: BorderSide.none,
                      ),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 12,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filled(
                  onPressed: _sendComment,
                  icon: const Icon(Icons.send_rounded),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
