import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/tables.dart';
import '../../canvas/presentation/brainstorm_canvas_screen.dart';
import '../../chat/presentation/chat_room_screen.dart';
import '../../notifications/presentation/persona_accountability_screen.dart';
import '../../sync/presentation/sync_providers.dart';
import '../../tasks/presentation/execution_board_screen.dart';
import 'workspace_providers.dart';

/// Groups -> Vibe (in-between) -> Chat / Ideas / To-Do Workspace Shell.
class WorkspaceShellScreen extends ConsumerStatefulWidget {
  const WorkspaceShellScreen({
    super.key,
    required this.workspaceId,
    this.initialTabIndex = 0,
  });

  final String workspaceId;
  final int initialTabIndex;

  @override
  ConsumerState<WorkspaceShellScreen> createState() =>
      _WorkspaceShellScreenState();
}

class _WorkspaceShellScreenState extends ConsumerState<WorkspaceShellScreen> {
  late int _selectedIndex = widget.initialTabIndex;

  Future<void> _setVibe(NotificationPersona persona) async {
    await ref.read(syncEngineProvider).upsertWorkspace(
          workspaceId: widget.workspaceId,
          persona: persona,
        );
  }

  void _openVibeAlertsSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => FractionallySizedBox(
        heightFactor: 0.85,
        child: PersonaAccountabilityScreen(workspaceId: widget.workspaceId),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final workspace =
        ref.watch(workspaceDetailProvider(widget.workspaceId)).valueOrNull;
    final pendingOutbox =
        ref.watch(pendingOutboxCountProvider(widget.workspaceId)).valueOrNull ??
            0;
    final currentPersona =
        workspace?.notificationPersona ?? NotificationPersona.warmSupportive;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          workspace?.name ?? 'Group',
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        actions: [
          if (pendingOutbox > 0)
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: TextButton.icon(
                onPressed: () => ref.read(syncEngineProvider).flushOutbox(),
                icon: const Icon(Icons.sync_rounded, size: 18),
                label: Text('$pendingOutbox queued'),
              ),
            ),
        ],
      ),
      body: Column(
        children: [
          // Vibe bar in-between Group Header and Chat / Ideas / To-Do
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: const BoxDecoration(
              color: Colors.white,
              border: Border(
                bottom: BorderSide(color: Color(0xFFE2E8F0)),
              ),
            ),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  const Text(
                    'VIBE',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: Color(0xFF64748B),
                      letterSpacing: 0.8,
                    ),
                  ),
                  const SizedBox(width: 10),
                  _VibePill(
                    label: 'Sweet & Kind',
                    selected:
                        currentPersona == NotificationPersona.warmSupportive,
                    onTap: () => _setVibe(NotificationPersona.warmSupportive),
                  ),
                  const SizedBox(width: 6),
                  _VibePill(
                    label: 'Coach Mode',
                    selected:
                        currentPersona == NotificationPersona.startupHustle,
                    onTap: () => _setVibe(NotificationPersona.startupHustle),
                  ),
                  const SizedBox(width: 6),
                  _VibePill(
                    label: 'Funny Roast',
                    selected:
                        currentPersona == NotificationPersona.savageRoast,
                    onTap: () => _setVibe(NotificationPersona.savageRoast),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton.icon(
                    onPressed: _openVibeAlertsSheet,
                    icon: const Icon(Icons.notifications_active_outlined, size: 16),
                    label: const Text('Alerts'),
                  ),
                ],
              ),
            ),
          ),
          Expanded(
            child: IndexedStack(
              index: _selectedIndex,
              children: [
                ChatRoomScreen(
                  workspaceId: widget.workspaceId,
                  onConvertedToBoard: () => setState(() => _selectedIndex = 2),
                ),
                BrainstormCanvasScreen(
                  workspaceId: widget.workspaceId,
                  onPromotedToBoard: () => setState(() => _selectedIndex = 2),
                ),
                ExecutionBoardScreen(workspaceId: widget.workspaceId),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _selectedIndex,
        onDestinationSelected: (idx) => setState(() => _selectedIndex = idx),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.chat_bubble_outline_rounded),
            selectedIcon: Icon(Icons.chat_bubble_rounded),
            label: 'Chat',
          ),
          NavigationDestination(
            icon: Icon(Icons.lightbulb_outline_rounded),
            selectedIcon: Icon(Icons.lightbulb_rounded),
            label: 'Ideas',
          ),
          NavigationDestination(
            icon: Icon(Icons.check_box_outlined),
            selectedIcon: Icon(Icons.check_box_rounded),
            label: 'To-Do',
          ),
        ],
      ),
    );
  }
}

class _VibePill extends StatelessWidget {
  const _VibePill({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ChoiceChip(
      label: Text(label),
      selected: selected,
      onSelected: (_) => onTap(),
      selectedColor: const Color(0xFF0EA5E9),
      labelStyle: TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w700,
        color: selected ? Colors.white : const Color(0xFF334155),
      ),
    );
  }
}
