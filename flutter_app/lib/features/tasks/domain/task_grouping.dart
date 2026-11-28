import '../../../core/database/tables.dart';

enum SimpleListBucket {
  overdue('Overdue'),
  today('Today'),
  upcoming('Upcoming'),
  completed('Completed');

  const SimpleListBucket(this.label);
  final String label;
}

class TaskGrouping {
  const TaskGrouping._();

  static bool isOverdue(TaskRow task, DateTime now) {
    final status = TaskStatus.fromWire(task.status);
    if (status == TaskStatus.done) return false;
    if (task.isOverdueFlagged) return true;
    final dueMs = task.dueAtMs;
    if (dueMs == null) return false;
    return dueMs < now.millisecondsSinceEpoch;
  }

  static bool isStagnant(TaskRow task, DateTime now) {
    final status = TaskStatus.fromWire(task.status);
    if (status != TaskStatus.todo) return false;
    final elapsedMs = now.millisecondsSinceEpoch - task.updatedAtMs;
    return elapsedMs > const Duration(hours: 48).inMilliseconds;
  }

  static SimpleListBucket bucketFor(TaskRow task, DateTime now) {
    final status = TaskStatus.fromWire(task.status);
    if (status == TaskStatus.done) {
      return SimpleListBucket.completed;
    }
    if (isOverdue(task, now)) {
      return SimpleListBucket.overdue;
    }
    final dueMs = task.dueAtMs;
    if (dueMs != null) {
      final due = DateTime.fromMillisecondsSinceEpoch(dueMs);
      final endOfToday = DateTime(now.year, now.month, now.day, 23, 59, 59, 999);
      if (!due.isAfter(endOfToday)) {
        return SimpleListBucket.today;
      }
    }
    return SimpleListBucket.upcoming;
  }

  static Map<SimpleListBucket, List<TaskRow>> groupForSimpleList(
    List<TaskRow> tasks,
    DateTime now,
  ) {
    final grouped = <SimpleListBucket, List<TaskRow>>{
      for (final b in SimpleListBucket.values) b: <TaskRow>[],
    };

    for (final task in tasks) {
      grouped[bucketFor(task, now)]!.add(task);
    }
    return grouped;
  }

  static Map<TaskStatus, List<TaskRow>> groupForKanban(List<TaskRow> tasks) {
    final grouped = <TaskStatus, List<TaskRow>>{
      for (final s in TaskStatus.values) s: <TaskRow>[],
    };

    for (final task in tasks) {
      final status = TaskStatus.fromWire(task.status);
      grouped[status]!.add(task);
    }
    return grouped;
  }
}
