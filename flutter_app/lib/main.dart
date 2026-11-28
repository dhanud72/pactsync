import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'core/database/tables.dart';
import 'core/providers/database_provider.dart';
import 'features/sync/data/supabase_fcm_transport.dart';
import 'features/sync/presentation/sync_providers.dart';
import 'features/workspace/presentation/workspace_shell_screen.dart';

const String _supabaseUrl = String.fromEnvironment('SUPABASE_URL');
const String _supabaseAnonKey = String.fromEnvironment('SUPABASE_ANON_KEY');

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  if (_supabaseUrl.isNotEmpty && _supabaseAnonKey.isNotEmpty) {
    await Firebase.initializeApp();
    FirebaseMessaging.onBackgroundMessage(pactSyncFcmBackgroundHandler);
    await Supabase.initialize(
      url: _supabaseUrl,
      anonKey: _supabaseAnonKey,
    );
  }

  runApp(
    ProviderScope(
      overrides: [
        localDeviceIdProvider.overrideWithValue('device-local-primary'),
        localMemberIdProvider.overrideWithValue('member-local-primary'),
      ],
      child: const PactSyncApp(),
    ),
  );
}

class PactSyncApp extends ConsumerWidget {
  const PactSyncApp({super.key});

  static ThemeData buildSystemRpgTheme() {
    const daylightBg = Color(0xFFF4F7FC);
    const cardWhite = Color(0xFFFFFFFF);
    const skyBlue = Color(0xFF0EA5E9);
    const sunnyGold = Color(0xFFF59E0B);
    const inkSlate = Color(0xFF0F172A);

    final colorScheme = ColorScheme.light(
      primary: skyBlue,
      onPrimary: Colors.white,
      secondary: sunnyGold,
      onSecondary: inkSlate,
      surface: cardWhite,
      onSurface: inkSlate,
    );

    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: daylightBg,
      appBarTheme: const AppBarTheme(
        backgroundColor: cardWhite,
        foregroundColor: inkSlate,
        elevation: 0,
        scrolledUnderElevation: 0,
      ),
      cardTheme: CardThemeData(
        color: cardWhite,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(24),
          side: const BorderSide(color: Color(0xFFE2E8F0), width: 1),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: skyBlue,
          foregroundColor: Colors.white,
          shape: const StadiumBorder(),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: cardWhite,
        indicatorColor: const Color(0x1F0EA5E9),
        labelTextStyle: WidgetStateProperty.all(
          const TextStyle(fontWeight: FontWeight.w700, fontSize: 12),
        ),
      ),
    );
  }

  Future<void> _createOfflineWorkspace(
    BuildContext context,
    WidgetRef ref,
  ) async {
    final controller = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Group'),
        content: TextField(
          controller: controller,
          autofocus: true,
          decoration: const InputDecoration(
            hintText: 'e.g., Family or Friends',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              final text = controller.text.trim();
              if (text.isNotEmpty) Navigator.of(ctx).pop(text);
            },
            child: const Text('Create'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (name == null || name.isEmpty) return;

    final ws = await ref.read(syncEngineProvider).createWorkspace(
          name: name,
          inviteSecretKey:
              'pactsync://join/${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}',
          creatorDisplayName: 'You',
        );

    if (!context.mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => WorkspaceShellScreen(workspaceId: ws.id),
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(appDatabaseProvider);
    ref.watch(syncEngineProvider);

    return MaterialApp(
      title: 'PactSync',
      debugShowCheckedModeBanner: false,
      theme: buildSystemRpgTheme(),
      home: StreamBuilder<List<WorkspaceRow>>(
        stream: db.watchWorkspaces(),
        builder: (context, snapshot) {
          final workspaces = snapshot.data ?? const <WorkspaceRow>[];
          return Scaffold(
            appBar: AppBar(
              title: const Text(
                'PactSync',
                style: TextStyle(fontWeight: FontWeight.w800),
              ),
            ),
            body: workspaces.isEmpty
                ? const Center(
                    child: Padding(
                      padding: EdgeInsets.all(24),
                      child: Text(
                        'Tap + to start your first squad.',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                  )
                : ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: workspaces.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 12),
                    itemBuilder: (context, index) {
                      final ws = workspaces[index];
                      return Card(
                        child: ListTile(
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 16,
                            vertical: 8,
                          ),
                          leading: const CircleAvatar(
                            backgroundColor: Color(0x3338BDF8),
                            foregroundColor: Color(0xFF38BDF8),
                            child: Icon(Icons.groups_rounded),
                          ),
                          title: Text(
                            ws.name,
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          trailing: const Icon(Icons.chevron_right_rounded),
                          onTap: () {
                            Navigator.of(context).push(
                              MaterialPageRoute<void>(
                                builder: (_) =>
                                    WorkspaceShellScreen(workspaceId: ws.id),
                              ),
                            );
                          },
                        ),
                      );
                    },
                  ),
            floatingActionButton: FloatingActionButton.extended(
              backgroundColor: const Color(0xFF38BDF8),
              foregroundColor: const Color(0xFF090E1A),
              onPressed: () => _createOfflineWorkspace(context, ref),
              icon: const Icon(Icons.add_rounded),
              label: const Text(
                'New Squad',
                style: TextStyle(fontWeight: FontWeight.w800),
              ),
            ),
          );
        },
      ),
    );
  }
}
