import 'package:flutter/material.dart';

import '../../../../core/database/tables.dart';
import '../../domain/task_grouping.dart';
import 'task_card.dart';

class KanbanBoardView extends StatelessWidget {
  const KanbanBoardView({
    super.key,
    required this.tasks,
    required this.membersById,
    required this.onToggleDone,
    required this.onNudge,
    required this.onDropTaskToStatus,
    this.onOpenComments,
  });

  final List<TaskRow> tasks;
  final Map<String, MemberRow> membersById;
  final ValueChanged<TaskRow> onToggleDone;
  final ValueChanged<TaskRow> onNudge;
  final void Function(TaskRow task, TaskStatus targetStatus) onDropTaskToStatus;
  final ValueChanged<TaskRow>? onOpenComments;

  static const _columns = <(TaskStatus, String)>[
    (TaskStatus.backlog, 'Backlog'),
    (TaskStatus.todo, 'To Do'),
    (TaskStatus.doing, 'Doing'),
    (TaskStatus.stuck, 'Stuck / Blocked'),
    (TaskStatus.done, 'Done'),
  ];

  @override
  Widget build(BuildContext context) {
    final grouped = TaskGrouping.groupForKanban(tasks);

    return ListView.separated(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
      itemCount: _columns.length,
      separatorBuilder: (_, __) => const SizedBox(width: 12),
      itemBuilder: (context, index) {
        final (status, label) = _columns[index];
        final columnTasks = grouped[status] ?? const <TaskRow>[];

        return SizedBox(
          width: 292,
          child: DragTarget<TaskRow>(
            onWillAcceptWithDetails: (details) =>
                details.data.status != status.wireValue,
            onAcceptWithDetails: (details) =>
                onDropTaskToStatus(details.data, status),
            builder: (context, candidateData, _) {
              final isHovered = candidateData.isNotEmpty;
              final theme = Theme.of(context);

              return AnimatedContainer(
                duration: const Duration(milliseconds: 160),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: isHovered
                      ? theme.colorScheme.primaryContainer.withValues(alpha: 0.35)
                      : theme.colorScheme.surfaceContainerLow,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(
                    color: isHovered
                        ? theme.colorScheme.primary
                        : theme.colorScheme.outlineVariant.withValues(alpha: 0.6),
                    width: isHovered ? 1.5 : 1,
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 4,
                        vertical: 4,
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            label,
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          Text(
                            '${columnTasks.length}',
                            style: theme.textTheme.labelMedium?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                    Expanded(
                      child: columnTasks.isEmpty
                          ? Center(
                              child: Text(
                                status.requiresOwnership
                                    ? 'Drop here\n(owner + due required)'
                                    : 'No tasks here',
                                textAlign: TextAlign.center,
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ),
                            )
                          : ListView.separated(
                              itemCount: columnTasks.length,
                              separatorBuilder: (_, __) =>
                                  const SizedBox(height: 8),
                              itemBuilder: (context, cardIndex) {
                                final task = columnTasks[cardIndex];
                                final card = TaskCard(
                                  task: task,
                                  assignee: task.assigneeId != null
                                      ? membersById[task.assigneeId]
                                      : null,
                                  compact: true,
                                  onToggleDone: () => onToggleDone(task),
                                  onNudge: () => onNudge(task),
                                  onChangeStatus: (next) =>
                                      onDropTaskToStatus(task, next),
                                  onOpenComments: onOpenComments != null
                                      ? () => onOpenComments!(task)
                                      : null,
                                );

                                return LongPressDraggable<TaskRow>(
                                  data: task,
                                  feedback: Material(
                                    elevation: 6,
                                    borderRadius: BorderRadius.circular(18),
                                    child: SizedBox(width: 268, child: card),
                                  ),
                                  childWhenDragging: Opacity(
                                    opacity: 0.35,
                                    child: card,
                                  ),
                                  child: card,
                                );
                              },
                            ),
                    ),
                  ],
                ),
              );
            },
          ),
        );
      },
    );
  }
}
