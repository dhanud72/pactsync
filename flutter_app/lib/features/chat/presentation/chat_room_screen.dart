import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/database/tables.dart';
import '../../../../core/providers/database_provider.dart';
import '../../../sync/presentation/sync_providers.dart';
import '../../../tasks/presentation/widgets/ownership_prompt_sheet.dart';
import '../../../workspace/presentation/workspace_providers.dart';
import '../chat_providers.dart';

/// Tab 3: Contextual Group Chat Room supporting replies, @mentions,
/// nudge/overdue alerts, and long-press Chat-to-Task conversion.
class ChatRoomScreen extends ConsumerStatefulWidget {
  const ChatRoomScreen({
    super.key,
    required this.workspaceId,
    this.onConvertedToBoard,
  });

  final String workspaceId;
  final VoidCallback? onConvertedToBoard;

  @override
  ConsumerState<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends ConsumerState<ChatRoomScreen> {
  final TextEditingController _composerController = TextEditingController();
  final ScrollController _scrollController = ScrollController();

  ChatMessageRow? _replyTarget;

  @override
  void dispose() {
    _composerController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _sendMessage() async {
    final body = _composerController.text.trim();
    if (body.isEmpty) return;

    final replyId = _replyTarget?.id;
    _composerController.clear();
    setState(() => _replyTarget = null);

    await ref.read(syncEngineProvider).sendChatMessage(
          workspaceId: widget.workspaceId,
          body: body,
          replyToMessageId: replyId,
        );
  }

  Future<void> _turnMessageIntoTask(
    ChatMessageRow message,
    List<MemberRow> members,
  ) async {
    final lowerBody = message.body.toLowerCase();
    MemberRow? mentionedMember;
    for (final m in members) {
      final firstName = m.displayName.split(' ').first.toLowerCase();
      if (lowerBody.contains('@$firstName') ||
          lowerBody.contains(m.displayName.toLowerCase())) {
        mentionedMember = m;
        break;
      }
    }

    final selection = await showOwnershipPromptSheet(
      context: context,
      taskTitle: message.body,
      targetStatus: TaskStatus.todo,
      members: members,
      initialAssigneeId: mentionedMember?.id ?? message.senderId,
      initialDueAtMs: DateTime.now()
          .add(const Duration(hours: 24))
          .millisecondsSinceEpoch,
    );
    if (selection == null) return;

    await ref.read(syncEngineProvider).createTask(
          workspaceId: widget.workspaceId,
          title: message.body.trim(),
          initialStatus: TaskStatus.todo,
          assigneeId: selection.assigneeId,
          dueAtMs: selection.dueAtMs,
          sourceChatMessageId: message.id,
        );

    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Turned chat message into To Do task'),
        behavior: SnackBarBehavior.floating,
      ),
    );
    widget.onConvertedToBoard?.call();
  }

  void _showMessageActions(
    ChatMessageRow message,
    List<MemberRow> members,
  ) {
    showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.reply_rounded),
              title: const Text('Reply'),
              onTap: () {
                Navigator.of(ctx).pop();
                setState(() => _replyTarget = message);
              },
            ),
            ListTile(
              leading: const Icon(Icons.task_alt_rounded),
              title: const Text('Turn into Task'),
              subtitle: const Text(
                'Pre-fills owner & asks for deadline before adding to To Do',
              ),
              onTap: () {
                Navigator.of(ctx).pop();
                _turnMessageIntoTask(message, members);
              },
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final chatAsync = ref.watch(workspaceChatProvider(widget.workspaceId));
    final membersAsync =
        ref.watch(workspaceMembersProvider(widget.workspaceId));
    final localMemberId = ref.watch(localMemberIdProvider);

    final members = membersAsync.valueOrNull ?? const <MemberRow>[];
    final membersById = {for (final m in members) m.id: m};

    return Column(
      children: [
        if (members.isNotEmpty)
          SizedBox(
            height: 46,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              scrollDirection: Axis.horizontal,
              itemCount: members.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (ctx, index) {
                final m = members[index];
                return ActionChip(
                  label: Text('@${m.displayName.split(' ').first}'),
                  onPressed: () {
                    final prefix = _composerController.text.isEmpty
                        ? ''
                        : '${_composerController.text.trimRight()} ';
                    _composerController.text =
                        '$prefix@${m.displayName.split(' ').first} ';
                    _composerController.selection = TextSelection.fromPosition(
                      TextPosition(offset: _composerController.text.length),
                    );
                  },
                );
              },
            ),
          ),
        Expanded(
          child: chatAsync.when(
            loading: () =>
                const Center(child: CircularProgressIndicator.adaptive()),
            error: (err, _) =>
                Center(child: Text('Could not load local chat: $err')),
            data: (messages) {
              if (messages.isEmpty) {
                return const Center(
                  child: Text(
                    'No messages yet. Start brainstorming with your group.',
                  ),
                );
              }
              final byId = {for (final m in messages) m.id: m};

              return ListView.separated(
                controller: _scrollController,
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                itemCount: messages.length,
                separatorBuilder: (_, __) => const SizedBox(height: 10),
                itemBuilder: (ctx, index) {
                  final msg = messages[index];
                  final type = ChatMessageType.fromWire(msg.messageType);
                  final sender = membersById[msg.senderId];
                  final isMine = msg.senderId == localMemberId;

                  if (type == ChatMessageType.systemAccountability) {
                    return Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFEF2F2),
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(color: const Color(0xFFFCA5A5)),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Icon(
                            Icons.warning_amber_rounded,
                            color: Color(0xFFDC2626),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text(
                                  'Public Overdue Alert',
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w800,
                                    color: Color(0xFFB91C1C),
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(msg.body),
                              ],
                            ),
                          ),
                        ],
                      ),
                    );
                  }

                  if (type == ChatMessageType.nudge) {
                    return Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFFFBEB),
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(color: const Color(0xFFFDE68A)),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Icon(
                            Icons.notifications_active_rounded,
                            color: Color(0xFFD97706),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Nudge from ${sender?.displayName ?? 'Teammate'}',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF92400E),
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(msg.body),
                              ],
                            ),
                          ),
                        ],
                      ),
                    );
                  }

                  final replyMsg = msg.replyToMessageId != null
                      ? byId[msg.replyToMessageId]
                      : null;

                  return GestureDetector(
                    onLongPress: () => _showMessageActions(msg, members),
                    child: Column(
                      crossAxisAlignment: isMine
                          ? CrossAxisAlignment.end
                          : CrossAxisAlignment.start,
                      children: [
                        Padding(
                          padding: const EdgeInsets.only(bottom: 4),
                          child: Text(
                            isMine
                                ? 'You'
                                : (sender?.displayName ?? 'Member'),
                            style: Theme.of(context)
                                .textTheme
                                .labelSmall
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                        ),
                        Container(
                          constraints: const BoxConstraints(maxWidth: 310),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 11,
                          ),
                          decoration: BoxDecoration(
                            color: isMine
                                ? const Color(0xFF2563EB)
                                : const Color(0xFFF1F5F9),
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (replyMsg != null)
                                Container(
                                  margin: const EdgeInsets.only(bottom: 6),
                                  padding: const EdgeInsets.all(8),
                                  decoration: BoxDecoration(
                                    color: isMine
                                        ? Colors.white.withValues(alpha: 0.16)
                                        : Colors.white,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Text(
                                    replyMsg.body,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: isMine
                                          ? Colors.white70
                                          : Colors.black54,
                                    ),
                                  ),
                                ),
                              Text(
                                msg.body,
                                style: TextStyle(
                                  color: isMine
                                      ? Colors.white
                                      : const Color(0xFF0F172A),
                                ),
                              ),
                              if (msg.convertedTaskId != null)
                                Padding(
                                  padding: const EdgeInsets.only(top: 6),
                                  child: Text(
                                    'Converted to Task',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: isMine
                                          ? Colors.white70
                                          : const Color(0xFF047857),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 2),
                        TextButton.icon(
                          style: TextButton.styleFrom(
                            visualDensity: VisualDensity.compact,
                            padding: const EdgeInsets.symmetric(horizontal: 8),
                          ),
                          onPressed: () => _turnMessageIntoTask(msg, members),
                          icon: const Icon(Icons.add_task_rounded, size: 14),
                          label: const Text('Turn into Task'),
                        ),
                      ],
                    ),
                  );
                },
              );
            },
          ),
        ),
        if (_replyTarget != null)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            color: Theme.of(context).colorScheme.surfaceContainerHighest,
            child: Row(
              children: [
                const Icon(Icons.reply_rounded, size: 16),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Replying to: ${_replyTarget!.body}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
                IconButton(
                  visualDensity: VisualDensity.compact,
                  onPressed: () => setState(() => _replyTarget = null),
                  icon: const Icon(Icons.close_rounded, size: 18),
                ),
              ],
            ),
          ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _composerController,
                    textInputAction: TextInputAction.send,
                    onSubmitted: (_) => _sendMessage(),
                    decoration: InputDecoration(
                      hintText: 'Message group chat...',
                      filled: true,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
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
                  onPressed: _sendMessage,
                  icon: const Icon(Icons.send_rounded),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
