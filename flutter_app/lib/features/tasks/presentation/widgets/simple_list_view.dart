import 'package:flutter/material.dart';

import '../../../../core/database/tables.dart';
import '../../domain/task_grouping.dart';
import 'task_card.dart';

class SimpleListView extends StatelessWidget {
  const SimpleListView({
    super.key,
    required this.tasks,
    required this.membersById,
    required this.onToggleDone,
    required this.onNudge,
    required this.onChangeStatus,
    this.onOpenComments,
  });

  final List<TaskRow> tasks;
  final Map<String, MemberRow> membersById;
  final ValueChanged<TaskRow> onToggleDone;
  final ValueChanged<TaskRow> onNudge;
  final void Function(TaskRow task, TaskStatus targetStatus) onChangeStatus;
  final ValueChanged<TaskRow>? onOpenComments;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final grouped = TaskGrouping.groupForSimpleList(tasks, now);
    final sections = SimpleListBucket.values
        .where((bucket) => grouped[bucket]!.isNotEmpty)
        .toList();

    if (sections.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.check_circle_outline_rounded,
                size: 56,
                color: Theme.of(context).colorScheme.primary.withValues(alpha: 0.6),
              ),
              const SizedBox(height: 12),
              Text(
                'Nothing on the board yet',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 6),
              Text(
                'Add a task below or promote an idea from your Brainstorm Canvas.',
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
        ),
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
      itemCount: sections.length,
      itemBuilder: (context, sectionIndex) {
        final bucket = sections[sectionIndex];
        final items = grouped[bucket]!;
        final isOverdueSection = bucket == SimpleListBucket.overdue;

        return Padding(
          padding: const EdgeInsets.only(bottom: 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
                child: Row(
                  children: [
                    Text(
                      bucket.label,
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                            fontWeight: FontWeight.w700,
                            color: isOverdueSection
                                ? Theme.of(context).colorScheme.error
                                : Theme.of(context).colorScheme.onSurface,
                          ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      '${items.length}',
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                            color: Theme.of(context).colorScheme.onSurfaceVariant,
                          ),
                    ),
                  ],
                ),
              ),
              ...items.map(
                (task) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: TaskCard(
                    task: task,
                    assignee: task.assigneeId != null
                        ? membersById[task.assigneeId]
                        : null,
                    onToggleDone: () => onToggleDone(task),
                    onNudge: () => onNudge(task),
                    onChangeStatus: (next) => onChangeStatus(task, next),
                    onOpenComments: onOpenComments != null
                        ? () => onOpenComments!(task)
                        : null,
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
