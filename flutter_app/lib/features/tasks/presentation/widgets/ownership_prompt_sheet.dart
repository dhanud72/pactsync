import 'package:flutter/material.dart';

import '../../../core/database/tables.dart';

class OwnershipSelection {
  const OwnershipSelection({
    required this.assigneeId,
    required this.dueAtMs,
  });

  final String assigneeId;
  final int dueAtMs;
}

/// Modal bottom sheet enforcing the Strict Ownership Rule before moving a task
/// into `To Do` or `Doing`.
Future<OwnershipSelection?> showOwnershipPromptSheet({
  required BuildContext context,
  required String taskTitle,
  required TaskStatus targetStatus,
  required List<MemberRow> members,
  String? initialAssigneeId,
  int? initialDueAtMs,
}) {
  return showModalBottomSheet<OwnershipSelection>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (ctx) => _OwnershipPromptBody(
      taskTitle: taskTitle,
      targetStatus: targetStatus,
      members: members,
      initialAssigneeId: initialAssigneeId,
      initialDueAtMs: initialDueAtMs,
    ),
  );
}

class _OwnershipPromptBody extends StatefulWidget {
  const _OwnershipPromptBody({
    required this.taskTitle,
    required this.targetStatus,
    required this.members,
    this.initialAssigneeId,
    this.initialDueAtMs,
  });

  final String taskTitle;
  final TaskStatus targetStatus;
  final List<MemberRow> members;
  final String? initialAssigneeId;
  final int? initialDueAtMs;

  @override
  State<_OwnershipPromptBody> createState() => _OwnershipPromptBodyState();
}

class _OwnershipPromptBodyState extends State<_OwnershipPromptBody> {
  String? _selectedMemberId;
  DateTime? _selectedDateTime;

  @override
  void initState() {
    super.initState();
    _selectedMemberId = widget.initialAssigneeId ??
        (widget.members.isNotEmpty ? widget.members.first.id : null);
    if (widget.initialDueAtMs != null) {
      _selectedDateTime =
          DateTime.fromMillisecondsSinceEpoch(widget.initialDueAtMs!);
    } else {
      final tomorrow = DateTime.now().add(const Duration(days: 1));
      _selectedDateTime = DateTime(
        tomorrow.year,
        tomorrow.month,
        tomorrow.day,
        17,
        0,
      );
    }
  }

  Future<void> _pickDateTime() async {
    final now = DateTime.now();
    final base = _selectedDateTime ?? now.add(const Duration(days: 1));

    final pickedDate = await showDatePicker(
      context: context,
      initialDate: base.isBefore(now) ? now : base,
      firstDate: now.subtract(const Duration(days: 1)),
      lastDate: now.add(const Duration(days: 365 * 2)),
    );
    if (pickedDate == null || !mounted) return;

    final pickedTime = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(base),
    );
    if (!mounted) return;

    final time = pickedTime ?? const TimeOfDay(hour: 17, minute: 0);
    setState(() {
      _selectedDateTime = DateTime(
        pickedDate.year,
        pickedDate.month,
        pickedDate.day,
        time.hour,
        time.minute,
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final canConfirm =
        _selectedMemberId != null && _selectedDateTime != null;
    final targetLabel =
        widget.targetStatus == TaskStatus.doing ? 'Doing' : 'To Do';

    return Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        4,
        20,
        MediaQuery.of(context).viewInsets.bottom + 24,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Who owns this & when is it due?',
            style: theme.textTheme.titleLarge?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            'Tasks in "$targetLabel" require exactly one owner and a clear deadline so nothing slips.',
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: 16),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.45),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Text(
              widget.taskTitle,
              style: theme.textTheme.titleSmall?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          const SizedBox(height: 18),
          Text(
            'Pick 1 Owner',
            style: theme.textTheme.labelLarge?.copyWith(
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: widget.members.map((member) {
              final selected = member.id == _selectedMemberId;
              return ChoiceChip(
                label: Text(member.displayName),
                selected: selected,
                onSelected: (_) {
                  setState(() => _selectedMemberId = member.id);
                },
              );
            }).toList(),
          ),
          const SizedBox(height: 18),
          Text(
            'Set Deadline',
            style: theme.textTheme.labelLarge?.copyWith(
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _pickDateTime,
                  icon: const Icon(Icons.event_rounded),
                  label: Text(
                    _selectedDateTime == null
                        ? 'Choose date & time'
                        : '${_selectedDateTime!.month}/${_selectedDateTime!.day} · '
                            '${_selectedDateTime!.hour.toString().padLeft(2, '0')}:'
                            '${_selectedDateTime!.minute.toString().padLeft(2, '0')}',
                  ),
                ),
              ),
              const SizedBox(width: 8),
              ActionChip(
                label: const Text('+24h'),
                onPressed: () {
                  setState(() {
                    _selectedDateTime =
                        DateTime.now().add(const Duration(hours: 24));
                  });
                },
              ),
            ],
          ),
          const SizedBox(height: 22),
          SizedBox(
            width: double.infinity,
            height: 48,
            child: FilledButton(
              onPressed: canConfirm
                  ? () {
                      Navigator.of(context).pop(
                        OwnershipSelection(
                          assigneeId: _selectedMemberId!,
                          dueAtMs: _selectedDateTime!.millisecondsSinceEpoch,
                        ),
                      );
                    }
                  : null,
              child: Text('Move to $targetLabel'),
            ),
          ),
        ],
      ),
    );
  }
}
