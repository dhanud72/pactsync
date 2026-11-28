import '../../../core/database/tables.dart';

/// Pure local persona message formatter for offline accountability reminders.
class PersonaMessageFormatter {
  const PersonaMessageFormatter._();

  static String formatDeadlineReminder({
    required NotificationPersona persona,
    required String taskTitle,
    required Duration remaining,
  }) {
    final hours = remaining.inHours;
    final timeLabel = hours <= 0
        ? 'soon'
        : hours == 1
            ? 'in 1 hour'
            : 'in $hours hours';

    return switch (persona) {
      NotificationPersona.warmSupportive =>
        "Friendly heads-up: '$taskTitle' is due $timeLabel. Need a hand?",
      NotificationPersona.startupHustle =>
        "Clock is ticking ($timeLabel): '$taskTitle'. Ship it or unblock now.",
      NotificationPersona.savageRoast =>
        "Due $timeLabel and '$taskTitle' isn't done? Bold strategy. Move it.",
    };
  }

  static String formatStagnationAlert({
    required NotificationPersona persona,
    required String taskTitle,
    required int untouchedHours,
  }) {
    return switch (persona) {
      NotificationPersona.warmSupportive =>
        "Checking in gently: '$taskTitle' has been waiting ${untouchedHours}h in To Do. Ready to start?",
      NotificationPersona.startupHustle =>
        "${untouchedHours}h untouched in To Do: '$taskTitle'. Move it to Doing or cut it.",
      NotificationPersona.savageRoast =>
        "Still in 'To Do' after ${untouchedHours}h? At this speed your project finishes in 2035. Get moving.",
    };
  }
}
