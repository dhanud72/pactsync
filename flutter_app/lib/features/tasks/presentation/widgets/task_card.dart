import 'package:flutter/material.dart';

import '../../../../core/database/tables.dart';
import '../../domain/task_grouping.dart';

class TaskCard extends StatelessWidget {
  const TaskCard({
    super.key,
    required this.task,
    required this.assignee,
    required this.onToggleDone,
    required this.onNudge,
    required this.onChangeStatus,
    this.onOpenComments,
    this.compact = false,
  });

  final TaskRow task;
  final MemberRow? assignee;
  final VoidCallback onToggleDone;
  final VoidCallback onNudge;
  final ValueChanged<TaskStatus> onChangeStatus;
  final VoidCallback? onOpenComments;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final now = DateTime.now();
    final status = TaskStatus.fromWire(task.status);
    final isDone = status == TaskStatus.done;
    final overdue = TaskGrouping.isOverdue(task, now);
    final stagnant = TaskGrouping.isStagnant(task, now);

    final borderColor = overdue
        ? theme.colorScheme.error
        : theme.colorScheme.outlineVariant;
    final cardBg = overdue
        ? theme.colorScheme.errorContainer.withValues(alpha: 0.25)
        : theme.colorScheme.surface;

    return Card(
      elevation: 0,
      color: cardBg,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(color: borderColor, width: overdue ? 1.5 : 1),
      ),
      child: Padding(
        padding: EdgeInsets.all(compact ? 12 : 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(
                  width: 32,
                  height: 32,
                  child: Checkbox(
                    value: isDone,
                    shape: const CircleBorder(),
                    onChanged: (_) => onToggleDone(),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        task.title,
                        style: theme.textTheme.titleSmall?.copyWith(
                          fontWeight: FontWeight.w600,
                          decoration:
                              isDone ? TextDecoration.lineThrough : null,
                          color: isDone
                              ? theme.colorScheme.onSurfaceVariant
                              : theme.colorScheme.onSurface,
                        ),
                      ),
                      if (task.description.isNotEmpty && !compact) ...[
                        const SizedBox(height: 4),
                        Text(
                          task.description,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                if (onOpenComments != null)
                  IconButton(
                    tooltip: 'Task comments',
                    onPressed: onOpenComments,
                    icon: Icon(
                      Icons.chat_bubble_outline_rounded,
                      size: 19,
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                IconButton(
                  tooltip: 'Poke / Nudge owner',
                  onPressed: isDone ? null : onNudge,
                  icon: Icon(
                    Icons.notifications_active_outlined,
                    size: 20,
                    color: isDone
                        ? theme.colorScheme.outline
                        : theme.colorScheme.primary,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                _OwnerTag(assignee: assignee),
                if (task.dueAtMs != null)
                  _DueLabel(
                    dueAtMs: task.dueAtMs!,
                    overdue: overdue,
                  ),
                if (stagnant && !overdue)
                  Text(
                    '48h untouched',
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: Colors.amber.shade800,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                if (task.sourceNoteId != null)
                  Icon(
                    Icons.sticky_note_2_outlined,
                    size: 14,
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _OwnerTag extends StatelessWidget {
  const _OwnerTag({required this.assignee});

  final MemberRow? assignee;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final name = assignee?.displayName ?? 'Unassigned';
    final initial = name.isNotEmpty ? name[0].toUpperCase() : '?';

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        CircleAvatar(
          radius: 10,
          backgroundColor: assignee != null
              ? theme.colorScheme.primaryContainer
              : theme.colorScheme.surfaceContainerHighest,
          child: Text(
            initial,
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w700,
              color: theme.colorScheme.onPrimaryContainer,
            ),
          ),
        ),
        const SizedBox(width: 5),
        Text(
          name,
          style: theme.textTheme.labelSmall?.copyWith(
            fontWeight: FontWeight.w600,
            color: assignee == null
                ? theme.colorScheme.onSurfaceVariant
                : theme.colorScheme.onSurface,
          ),
        ),
      ],
    );
  }
}

class _DueLabel extends StatelessWidget {
  const _DueLabel({required this.dueAtMs, required this.overdue});

  final int dueAtMs;
  final bool overdue;

  @override
  Widget build(BuildContext context) {
    final dt = DateTime.fromMillisecondsSinceEpoch(dueAtMs);
    final formatted =
        '${dt.month}/${dt.day} ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';

    return Text(
      overdue ? 'Overdue · $formatted' : 'Due $formatted',
      style: Theme.of(context).textTheme.labelSmall?.copyWith(
            fontWeight: overdue ? FontWeight.w700 : FontWeight.w500,
            color: overdue
                ? Theme.of(context).colorScheme.error
                : Theme.of(context).colorScheme.onSurfaceVariant,
          ),
    );
  }
}
