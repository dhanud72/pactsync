import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/data/latest_all.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;
import 'package:workmanager/workmanager.dart';

import '../../../core/database/app_database.dart';
import '../../../core/database/tables.dart';
import '../../sync/application/sync_engine.dart';
import '../domain/persona_message_formatter.dart';

const String accountabilityPeriodicTaskName = 'pactsync.local.accountability';

/// Interactive lock-screen notification action IDs.
class NotificationActionIds {
  static const String startNow = 'start_now';
  static const String markDone = 'mark_done';
  static const String imStuck = 'im_stuck';
  static const String categoryId = 'pactsync_task_alert';
}

/// Top-level background callback registered with Workmanager.
@pragma('vm:entry-point')
void accountabilityWorkmanagerDispatcher() {
  Workmanager().executeTask((taskName, inputData) async {
    if (taskName != accountabilityPeriodicTaskName) return true;
    final db = AppDatabase();
    try {
      final scheduler = AccountabilityScheduler(db: db);
      await scheduler.initializeNotifications();
      await scheduler.evaluateAllWorkspacesLocally(
        localMemberId: inputData?['localMemberId'] as String? ?? '',
      );
      return true;
    } finally {
      await db.close();
    }
  });
}

/// Evaluates local Drift SQLite tasks on each phone completely offline and
/// schedules 24h / 2h deadline reminders, >48h stagnation alerts, and public
/// overdue flags.
class AccountabilityScheduler {
  AccountabilityScheduler({
    required AppDatabase db,
    SyncEngine? syncEngine,
    FlutterLocalNotificationsPlugin? notificationsPlugin,
    DateTime Function()? clock,
  })  : _db = db,
        _syncEngine = syncEngine,
        _notifications =
            notificationsPlugin ?? FlutterLocalNotificationsPlugin(),
        _clock = clock ?? DateTime.now;

  final AppDatabase _db;
  final SyncEngine? _syncEngine;
  final FlutterLocalNotificationsPlugin _notifications;
  final DateTime Function() _clock;
  bool _initialized = false;

  Future<void> initializeNotifications({
    void Function(NotificationResponse)? onDidReceiveResponse,
  }) async {
    if (_initialized) return;
    tz_data.initializeTimeZones();

    const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
    final darwinInit = DarwinInitializationSettings(
      notificationCategories: [
        DarwinNotificationCategory(
          NotificationActionIds.categoryId,
          actions: [
            DarwinNotificationAction.plain(
              NotificationActionIds.startNow,
              'Start Now',
            ),
            DarwinNotificationAction.plain(
              NotificationActionIds.markDone,
              'Mark Done',
            ),
            DarwinNotificationAction.plain(
              NotificationActionIds.imStuck,
              "I'm Stuck",
            ),
          ],
        ),
      ],
    );

    await _notifications.initialize(
      InitializationSettings(android: androidInit, iOS: darwinInit),
      onDidReceiveNotificationResponse: onDidReceiveResponse,
    );
    _initialized = true;
  }

  Future<void> registerBackgroundWorker({required String localMemberId}) async {
    await Workmanager().initialize(accountabilityWorkmanagerDispatcher);
    await Workmanager().registerPeriodicTask(
      accountabilityPeriodicTaskName,
      accountabilityPeriodicTaskName,
      frequency: const Duration(minutes: 15),
      inputData: {'localMemberId': localMemberId},
      existingWorkPolicy: ExistingWorkPolicy.replace,
    );
  }

  /// Processes interactive lock-screen notification action taps.
  Future<void> handleNotificationAction(NotificationResponse response) async {
    final rawPayload = response.payload;
    if (rawPayload == null || rawPayload.isEmpty) return;

    final decoded = jsonDecode(rawPayload) as Map<String, dynamic>;
    final taskId = decoded['taskId'] as String?;
    final workspaceId = decoded['workspaceId'] as String?;
    if (taskId == null || workspaceId == null) return;

    final targetStatus = switch (response.actionId) {
      NotificationActionIds.startNow => TaskStatus.doing,
      NotificationActionIds.markDone => TaskStatus.done,
      NotificationActionIds.imStuck => TaskStatus.stuck,
      _ => null,
    };
    if (targetStatus == null) return;

    final engine = _syncEngine;
    if (engine != null) {
      await engine.updateTaskFields(
        workspaceId: workspaceId,
        taskId: taskId,
        status: targetStatus,
      );
    } else {
      await (_db.update(_db.tasks)..where((t) => t.id.equals(taskId))).write(
        TasksCompanion(
          status: Value(targetStatus.wireValue),
          updatedAtMs: Value(_clock().millisecondsSinceEpoch),
        ),
      );
    }
  }

  Future<AccountabilityCheckReport> evaluateAllWorkspacesLocally({
    required String localMemberId,
  }) async {
    final allWorkspaces = await _db.select(_db.workspaces).get();
    var totalDeadlinesScheduled = 0;
    var totalStagnationAlerts = 0;
    var totalOverdueFlags = 0;

    for (final ws in allWorkspaces) {
      final report = await evaluateWorkspaceLocally(
        workspace: ws,
        localMemberId: localMemberId,
      );
      totalDeadlinesScheduled += report.deadlinesScheduled;
      totalStagnationAlerts += report.stagnationAlertsFired;
      totalOverdueFlags += report.overdueFlagsRaised;
    }

    return AccountabilityCheckReport(
      deadlinesScheduled: totalDeadlinesScheduled,
      stagnationAlertsFired: totalStagnationAlerts,
      overdueFlagsRaised: totalOverdueFlags,
    );
  }

  Future<AccountabilityCheckReport> evaluateWorkspaceLocally({
    required WorkspaceRow workspace,
    required String localMemberId,
  }) async {
    final now = _clock();
    final nowMs = now.millisecondsSinceEpoch;
    final persona = NotificationPersona.fromWire(workspace.notificationPersona);

    final tasks = await (_db.select(_db.tasks)
          ..where((t) => t.workspaceId.equals(workspace.id)))
        .get();

    var deadlinesScheduled = 0;
    var stagnationAlertsFired = 0;
    var overdueFlagsRaised = 0;

    for (final task in tasks) {
      final status = TaskStatus.fromWire(task.status);
      if (status == TaskStatus.done) continue;

      final isMyTask =
          localMemberId.isEmpty || task.assigneeId == localMemberId;

      // 1. Deadline Alerts (24h and 2h before dueAtMs) for assigned member
      final dueAtMs = task.dueAtMs;
      if (dueAtMs != null && isMyTask) {
        final due = DateTime.fromMillisecondsSinceEpoch(dueAtMs);
        final trigger24h = due.subtract(const Duration(hours: 24));
        final trigger2h = due.subtract(const Duration(hours: 2));

        if (trigger24h.isAfter(now)) {
          await _scheduleInteractiveNotification(
            id: _stableNotifId('${task.id}_24h'),
            title: workspace.name,
            body: PersonaMessageFormatter.formatDeadlineReminder(
              persona: persona,
              taskTitle: task.title,
              remaining: const Duration(hours: 24),
            ),
            when: trigger24h,
            workspaceId: workspace.id,
            taskId: task.id,
          );
          deadlinesScheduled += 1;
        }

        if (trigger2h.isAfter(now)) {
          await _scheduleInteractiveNotification(
            id: _stableNotifId('${task.id}_2h'),
            title: workspace.name,
            body: PersonaMessageFormatter.formatDeadlineReminder(
              persona: persona,
              taskTitle: task.title,
              remaining: const Duration(hours: 2),
            ),
            when: trigger2h,
            workspaceId: workspace.id,
            taskId: task.id,
          );
          deadlinesScheduled += 1;
        }
      }

      // 2. Stagnation Alert: >48h untouched in `To Do`
      if (status == TaskStatus.todo &&
          isMyTask &&
          task.stagnationNotifiedAtMs == null) {
        final ageMs = nowMs - task.updatedAtMs;
        const fortyEightHoursMs = 48 * 60 * 60 * 1000;
        if (ageMs >= fortyEightHoursMs) {
          final untouchedHours = (ageMs / (60 * 60 * 1000)).floor();
          await _showImmediateInteractiveNotification(
            id: _stableNotifId('${task.id}_stagnant'),
            title: '${workspace.name} · Stagnation Check',
            body: PersonaMessageFormatter.formatStagnationAlert(
              persona: persona,
              taskTitle: task.title,
              untouchedHours: untouchedHours,
            ),
            workspaceId: workspace.id,
            taskId: task.id,
          );
          await (_db.update(_db.tasks)..where((t) => t.id.equals(task.id)))
              .write(TasksCompanion(stagnationNotifiedAtMs: Value(nowMs)));
          stagnationAlertsFired += 1;
        }
      }

      // 3. Public Overdue Flag: turns task red on all boards & posts chat alert
      if (dueAtMs != null &&
          dueAtMs < nowMs &&
          (!task.isOverdueFlagged || task.overdueNotifiedAtMs == null)) {
        final engine = _syncEngine;
        if (engine != null) {
          if (!task.isOverdueFlagged) {
            await engine.updateTaskFields(
              workspaceId: workspace.id,
              taskId: task.id,
              isOverdueFlagged: true,
            );
          }
          if (task.overdueNotifiedAtMs == null) {
            await engine.sendChatMessage(
              workspaceId: workspace.id,
              taskId: null,
              messageType: ChatMessageType.systemAccountability,
              body:
                  'Overdue Alert: "${task.title}" passed its deadline without completion.',
            );
          }
        }
        await (_db.update(_db.tasks)..where((t) => t.id.equals(task.id)))
            .write(
          TasksCompanion(
            isOverdueFlagged: const Value(true),
            overdueNotifiedAtMs: Value(nowMs),
          ),
        );
        overdueFlagsRaised += 1;
      }
    }

    return AccountabilityCheckReport(
      deadlinesScheduled: deadlinesScheduled,
      stagnationAlertsFired: stagnationAlertsFired,
      overdueFlagsRaised: overdueFlagsRaised,
    );
  }

  NotificationDetails _buildNotificationDetails() {
    const androidActions = <AndroidNotificationAction>[
      AndroidNotificationAction(
        NotificationActionIds.startNow,
        'Start Now',
        showsUserInterface: false,
      ),
      AndroidNotificationAction(
        NotificationActionIds.markDone,
        'Mark Done',
        showsUserInterface: false,
      ),
      AndroidNotificationAction(
        NotificationActionIds.imStuck,
        "I'm Stuck",
        showsUserInterface: true,
      ),
    ];

    const androidDetails = AndroidNotificationDetails(
      'pactsync_accountability',
      'Task Accountability Alerts',
      channelDescription:
          'Local offline reminders for upcoming deadlines and stagnant tasks',
      importance: Importance.high,
      priority: Priority.high,
      actions: androidActions,
    );

    const darwinDetails = DarwinNotificationDetails(
      categoryIdentifier: NotificationActionIds.categoryId,
    );

    return const NotificationDetails(
      android: androidDetails,
      iOS: darwinDetails,
    );
  }

  Future<void> _scheduleInteractiveNotification({
    required int id,
    required String title,
    required String body,
    required DateTime when,
    required String workspaceId,
    required String taskId,
  }) async {
    final tzWhen = tz.TZDateTime.from(when, tz.local);
    await _notifications.zonedSchedule(
      id,
      title,
      body,
      tzWhen,
      _buildNotificationDetails(),
      payload: jsonEncode({'workspaceId': workspaceId, 'taskId': taskId}),
      androidScheduleMode: AndroidScheduleMode.exactAllowWhileIdle,
      uiLocalNotificationDateInterpretation:
          UILocalNotificationDateInterpretation.absoluteTime,
    );
  }

  Future<void> _showImmediateInteractiveNotification({
    required int id,
    required String title,
    required String body,
    required String workspaceId,
    required String taskId,
  }) async {
    await _notifications.show(
      id,
      title,
      body,
      _buildNotificationDetails(),
      payload: jsonEncode({'workspaceId': workspaceId, 'taskId': taskId}),
    );
  }

  int _stableNotifId(String key) => key.hashCode & 0x7fffffff;
}

class AccountabilityCheckReport {
  const AccountabilityCheckReport({
    required this.deadlinesScheduled,
    required this.stagnationAlertsFired,
    required this.overdueFlagsRaised,
  });

  final int deadlinesScheduled;
  final int stagnationAlertsFired;
  final int overdueFlagsRaised;
}
