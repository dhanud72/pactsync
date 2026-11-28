import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/tables.dart';
import '../../chat/presentation/widgets/task_comments_sheet.dart';
import '../../notifications/domain/persona_message_formatter.dart';
import '../../sync/presentation/sync_providers.dart';
import '../../workspace/presentation/workspace_providers.dart';
import '../presentation/task_providers.dart';
import 'widgets/kanban_board_view.dart';
import 'widgets/ownership_prompt_sheet.dart';
import 'widgets/simple_list_view.dart';

/// Tab 2: Execution Board supporting toggleable Simple List & Kanban Board
/// views with Strict Ownership enforcement and 1-tap Poke/Nudge.
class ExecutionBoardScreen extends ConsumerStatefulWidget {
  const ExecutionBoardScreen({
    super.key,
    required this.workspaceId,
  });

  final String workspaceId;

  @override
  ConsumerState<ExecutionBoardScreen> createState() =>
      _ExecutionBoardScreenState();
}

class _ExecutionBoardScreenState extends ConsumerState<ExecutionBoardScreen> {
  BoardViewMode? _overrideViewMode;

  Future<void> _moveTaskToStatus({
    required TaskRow task,
    required TaskStatus targetStatus,
    required List<MemberRow> members,
  }) async {
    String? nextAssignee = task.assigneeId;
    int? nextDueAt = task.dueAtMs;

    if (targetStatus.requiresOwnership &&
        (nextAssignee == null || nextAssignee.isEmpty || nextDueAt == null)) {
      final selection = await showOwnershipPromptSheet(
        context: context,
        taskTitle: task.title,
        targetStatus: targetStatus,
        members: members,
        initialAssigneeId: nextAssignee,
        initialDueAtMs: nextDueAt,
      );
      if (selection == null) return;
      nextAssignee = selection.assigneeId;
      nextDueAt = selection.dueAtMs;
    }

    final engine = ref.read(syncEngineProvider);
    await engine.updateTaskFields(
      workspaceId: widget.workspaceId,
      taskId: task.id,
      status: targetStatus,
      assigneeId: nextAssignee,
      dueAtMs: nextDueAt,
    );
  }

  Future<void> _toggleTaskDone(
    TaskRow task,
    List<MemberRow> members,
  ) async {
    final current = TaskStatus.fromWire(task.status);
    final next = current == TaskStatus.done ? TaskStatus.todo : TaskStatus.done;
    await _moveTaskToStatus(task: task, targetStatus: next, members: members);
  }

  Future<void> _sendNudge(
    TaskRow task,
    NotificationPersona persona,
    Map<String, MemberRow> membersById,
  ) async {
    final engine = ref.read(syncEngineProvider);
    final remaining = task.dueAtMs != null
        ? DateTime.fromMillisecondsSinceEpoch(task.dueAtMs!)
            .difference(DateTime.now())
        : const Duration(hours: 2);

    final formatted = PersonaMessageFormatter.formatDeadlineReminder(
      persona: persona,
      taskTitle: task.title,
      remaining: remaining,
    );
    final ownerName = task.assigneeId != null
        ? (membersById[task.assigneeId]?.displayName ?? 'Owner')
        : 'Team';

    await engine.sendChatMessage(
      workspaceId: widget.workspaceId,
      taskId: task.id,
      messageType: ChatMessageType.nudge,
      body: 'Nudge for $ownerName: $formatted',
    );

    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('Sent nudge to $ownerName'),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  Future<void> _showCreateTaskSheet() async {
    final controller = TextEditingController();
    final createdTitle = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(
          20,
          4,
          20,
          MediaQuery.of(ctx).viewInsets.bottom + 24,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'New Task',
              style: Theme.of(ctx).textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              autofocus: true,
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(
                hintText: 'What needs to get done?',
                border: OutlineInputBorder(),
              ),
              onSubmitted: (val) {
                if (val.trim().isNotEmpty) {
                  Navigator.of(ctx).pop(val.trim());
                }
              },
            ),
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              height: 48,
              child: FilledButton(
                onPressed: () {
                  final text = controller.text.trim();
                  if (text.isNotEmpty) {
                    Navigator.of(ctx).pop(text);
                  }
                },
                child: const Text('Add to Backlog'),
              ),
            ),
          ],
        ),
      ),
    );
    controller.dispose();

    if (createdTitle == null || createdTitle.isEmpty) return;
    await ref.read(syncEngineProvider).createTask(
          workspaceId: widget.workspaceId,
          title: createdTitle,
          status: TaskStatus.backlog,
        );
  }

  @override
  Widget build(BuildContext context) {
    final workspaceAsync =
        ref.watch(workspaceDetailProvider(widget.workspaceId));
    final tasksAsync = ref.watch(workspaceTasksProvider(widget.workspaceId));
    final membersAsync =
        ref.watch(workspaceMembersProvider(widget.workspaceId));

    final workspace = workspaceAsync.valueOrNull;
    final defaultMode = workspace != null
        ? BoardViewMode.fromWire(workspace.defaultBoardMode)
        : BoardViewMode.simpleList;
    final activeMode = _overrideViewMode ?? defaultMode;
    final persona = workspace != null
        ? NotificationPersona.fromWire(workspace.notificationPersona)
        : NotificationPersona.warmSupportive;

    final members = membersAsync.valueOrNull ?? const <MemberRow>[];
    final membersById = {for (final m in members) m.id: m};

    return Scaffold(
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: SegmentedButton<BoardViewMode>(
                    segments: const [
                      ButtonSegment(
                        value: BoardViewMode.simpleList,
                        icon: Icon(Icons.checklist_rounded),
                        label: Text('List'),
                      ),
                      ButtonSegment(
                        value: BoardViewMode.kanban,
                        icon: Icon(Icons.view_kanban_outlined),
                        label: Text('Kanban'),
                      ),
                    ],
                    selected: {activeMode},
                    onSelectionChanged: (selection) {
                      setState(() => _overrideViewMode = selection.first);
                    },
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: tasksAsync.when(
              loading: () =>
                  const Center(child: CircularProgressIndicator.adaptive()),
              error: (err, _) => Center(
                child: Text('Could not load local tasks: $err'),
              ),
              data: (tasks) {
                if (activeMode == BoardViewMode.simpleList) {
                  return SimpleListView(
                    tasks: tasks,
                    membersById: membersById,
                    onToggleDone: (t) => _toggleTaskDone(t, members),
                    onNudge: (t) => _sendNudge(t, persona, membersById),
                    onChangeStatus: (t, next) => _moveTaskToStatus(
                      task: t,
                      targetStatus: next,
                      members: members,
                    ),
                    onOpenComments: (t) => showTaskCommentsSheet(
                      context: context,
                      workspaceId: widget.workspaceId,
                      task: t,
                    ),
                  );
                }
                return KanbanBoardView(
                  tasks: tasks,
                  membersById: membersById,
                  onToggleDone: (t) => _toggleTaskDone(t, members),
                  onNudge: (t) => _sendNudge(t, persona, membersById),
                  onDropTaskToStatus: (t, next) => _moveTaskToStatus(
                    task: t,
                    targetStatus: next,
                    members: members,
                  ),
                  onOpenComments: (t) => showTaskCommentsSheet(
                    context: context,
                    workspaceId: widget.workspaceId,
                    task: t,
                  ),
                );
              },
            ),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _showCreateTaskSheet,
        icon: const Icon(Icons.add_task_rounded),
        label: const Text('Add Task'),
      ),
    );
  }
}
