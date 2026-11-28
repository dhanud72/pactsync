import 'package:drift/drift.dart' hide Column;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/tables.dart';
import '../../../core/providers/database_provider.dart';
import '../../sync/presentation/sync_providers.dart';
import '../../workspace/presentation/workspace_providers.dart';
import '../application/accountability_scheduler.dart';
import '../domain/persona_message_formatter.dart';

final accountabilitySchedulerProvider =
    Provider<AccountabilityScheduler>((ref) {
  final db = ref.watch(appDatabaseProvider);
  final syncEngine = ref.watch(syncEngineProvider);
  return AccountabilityScheduler(db: db, syncEngine: syncEngine);
});

/// Tab 4: Persona & Accountability Engine screen for choosing workspace reminder
/// tone and inspecting/running local Drift escalation checks.
class PersonaAccountabilityScreen extends ConsumerWidget {
  const PersonaAccountabilityScreen({
    super.key,
    required this.workspaceId,
  });

  final String workspaceId;

  Future<void> _updatePersona(
    WidgetRef ref,
    WorkspaceRow workspace,
    NotificationPersona persona,
  ) async {
    final db = ref.read(appDatabaseProvider);
    await (db.update(db.workspaces)..where((t) => t.id.equals(workspace.id)))
        .write(
      WorkspacesCompanion(
        notificationPersona: Value(persona.wireValue),
        updatedAtMs: Value(DateTime.now().millisecondsSinceEpoch),
      ),
    );
  }

  Future<void> _runLocalCheck(BuildContext context, WidgetRef ref) async {
    final ws =
        ref.read(workspaceDetailProvider(workspaceId)).valueOrNull;
    if (ws == null) return;

    final scheduler = ref.read(accountabilitySchedulerProvider);
    await scheduler.initializeNotifications();
    final report = await scheduler.evaluateWorkspaceLocally(
      workspace: ws,
      localMemberId: ref.read(localMemberIdProvider),
    );

    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          'Checked locally: ${report.deadlinesScheduled} deadline alerts, '
          '${report.stagnationAlertsFired} stagnation alerts, '
          '${report.overdueFlagsRaised} overdue flags.',
        ),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final workspaceAsync = ref.watch(workspaceDetailProvider(workspaceId));

    return workspaceAsync.when(
      loading: () => const Center(child: CircularProgressIndicator.adaptive()),
      error: (err, _) => Center(child: Text('Error loading settings: $err')),
      data: (workspace) {
        if (workspace == null) {
          return const Center(child: Text('Workspace not found locally.'));
        }

        final activePersona =
            NotificationPersona.fromWire(workspace.notificationPersona);

        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
          children: [
            Text(
              'Accountability Persona',
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 6),
            Text(
              'Pick how ${workspace.name} reminds people so you never have to sound like a nagging boss.',
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
            ),
            const SizedBox(height: 16),
            _PersonaChoiceCard(
              persona: NotificationPersona.warmSupportive,
              title: 'Warm & Supportive (Family Mode)',
              subtitle: 'Polite, encouraging nudges for home & shared errands.',
              sample: PersonaMessageFormatter.formatDeadlineReminder(
                persona: NotificationPersona.warmSupportive,
                taskTitle: 'Book plumber',
                remaining: const Duration(hours: 2),
              ),
              selected: activePersona == NotificationPersona.warmSupportive,
              onTap: () => _updatePersona(
                ref,
                workspace,
                NotificationPersona.warmSupportive,
              ),
            ),
            const SizedBox(height: 10),
            _PersonaChoiceCard(
              persona: NotificationPersona.startupHustle,
              title: 'Startup Hustle (Founder Mode)',
              subtitle: 'Direct, action-biased reminders focused on shipping.',
              sample: PersonaMessageFormatter.formatStagnationAlert(
                persona: NotificationPersona.startupHustle,
                taskTitle: 'Validate pricing',
                untouchedHours: 24,
              ),
              selected: activePersona == NotificationPersona.startupHustle,
              onTap: () => _updatePersona(
                ref,
                workspace,
                NotificationPersona.startupHustle,
              ),
            ),
            const SizedBox(height: 10),
            _PersonaChoiceCard(
              persona: NotificationPersona.savageRoast,
              title: 'Savage / Roast Mode (Close Friends)',
              subtitle: 'Humorous, brutally honest peer-pressure reminders.',
              sample: PersonaMessageFormatter.formatStagnationAlert(
                persona: NotificationPersona.savageRoast,
                taskTitle: 'Ship landing page',
                untouchedHours: 48,
              ),
              selected: activePersona == NotificationPersona.savageRoast,
              onTap: () => _updatePersona(
                ref,
                workspace,
                NotificationPersona.savageRoast,
              ),
            ),
            const SizedBox(height: 22),
            FilledButton.icon(
              onPressed: () => _runLocalCheck(context, ref),
              icon: const Icon(Icons.bolt_rounded),
              label: const Text('Run Local SQLite Accountability Check'),
            ),
          ],
        );
      },
    );
  }
}

class _PersonaChoiceCard extends StatelessWidget {
  const _PersonaChoiceCard({
    required this.persona,
    required this.title,
    required this.subtitle,
    required this.sample,
    required this.selected,
    required this.onTap,
  });

  final NotificationPersona persona;
  final String title;
  final String subtitle;
  final String sample;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      elevation: 0,
      color: selected
          ? theme.colorScheme.primaryContainer.withValues(alpha: 0.35)
          : theme.colorScheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(
          color: selected
              ? theme.colorScheme.primary
              : theme.colorScheme.outlineVariant,
          width: selected ? 1.8 : 1,
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      title,
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  if (selected)
                    Icon(
                      Icons.check_circle_rounded,
                      color: theme.colorScheme.primary,
                    ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                subtitle,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 10),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: theme.colorScheme.surfaceContainerHighest
                      .withValues(alpha: 0.5),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  '"$sample"',
                  style: theme.textTheme.bodySmall?.copyWith(
                    fontStyle: FontStyle.italic,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
