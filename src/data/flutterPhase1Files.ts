import pubspecYaml from '../../flutter_app/pubspec.yaml?raw';
import mainDart from '../../flutter_app/lib/main.dart?raw';
import tablesDart from '../../flutter_app/lib/core/database/tables.dart?raw';
import appDatabaseDart from '../../flutter_app/lib/core/database/app_database.dart?raw';
import databaseProviderDart from '../../flutter_app/lib/core/providers/database_provider.dart?raw';
import hlcDart from '../../flutter_app/lib/features/sync/domain/hlc.dart?raw';
import syncEventDart from '../../flutter_app/lib/features/sync/domain/sync_event.dart?raw';
import messageTransportDart from '../../flutter_app/lib/features/sync/data/message_transport_service.dart?raw';
import supabaseFcmTransportDart from '../../flutter_app/lib/features/sync/data/supabase_fcm_transport.dart?raw';
import websocketTransportDart from '../../flutter_app/lib/features/sync/data/websocket_transport.dart?raw';
import syncEngineDart from '../../flutter_app/lib/features/sync/application/sync_engine.dart?raw';
import syncProvidersDart from '../../flutter_app/lib/features/sync/presentation/sync_providers.dart?raw';
import workspaceProvidersDart from '../../flutter_app/lib/features/workspace/presentation/workspace_providers.dart?raw';
import canvasProvidersDart from '../../flutter_app/lib/features/canvas/presentation/canvas_providers.dart?raw';
import taskProvidersDart from '../../flutter_app/lib/features/tasks/presentation/task_providers.dart?raw';
import taskGroupingDart from '../../flutter_app/lib/features/tasks/domain/task_grouping.dart?raw';
import executionBoardScreenDart from '../../flutter_app/lib/features/tasks/presentation/execution_board_screen.dart?raw';
import simpleListViewDart from '../../flutter_app/lib/features/tasks/presentation/widgets/simple_list_view.dart?raw';
import kanbanBoardViewDart from '../../flutter_app/lib/features/tasks/presentation/widgets/kanban_board_view.dart?raw';
import ownershipPromptSheetDart from '../../flutter_app/lib/features/tasks/presentation/widgets/ownership_prompt_sheet.dart?raw';
import taskCardDart from '../../flutter_app/lib/features/tasks/presentation/widgets/task_card.dart?raw';
import chatProvidersDart from '../../flutter_app/lib/features/chat/presentation/chat_providers.dart?raw';
import personaFormatterDart from '../../flutter_app/lib/features/notifications/domain/persona_message_formatter.dart?raw';
import accountabilitySchedulerDart from '../../flutter_app/lib/features/notifications/application/accountability_scheduler.dart?raw';
import personaScreenDart from '../../flutter_app/lib/features/notifications/presentation/persona_accountability_screen.dart?raw';
import brainstormCanvasDart from '../../flutter_app/lib/features/canvas/presentation/brainstorm_canvas_screen.dart?raw';
import stickyNoteWidgetDart from '../../flutter_app/lib/features/canvas/presentation/widgets/sticky_note_widget.dart?raw';
import voiceDumpControllerDart from '../../flutter_app/lib/features/canvas/domain/voice_dump_controller.dart?raw';
import chatRoomScreenDart from '../../flutter_app/lib/features/chat/presentation/chat_room_screen.dart?raw';
import taskCommentsSheetDart from '../../flutter_app/lib/features/chat/presentation/widgets/task_comments_sheet.dart?raw';
import workspaceShellScreenDart from '../../flutter_app/lib/features/workspace/presentation/workspace_shell_screen.dart?raw';

export interface FlutterPhaseFile {
  path: string;
  folder: string;
  fileName: string;
  phase: 1 | 2 | 3;
  role: string;
  language: 'dart' | 'yaml';
  content: string;
}

export const FLUTTER_PHASE1_FILES: FlutterPhaseFile[] = [
  {
    path: 'lib/features/canvas/presentation/brainstorm_canvas_screen.dart',
    folder: 'lib/features/canvas/presentation',
    fileName: 'brainstorm_canvas_screen.dart',
    phase: 3,
    role: 'Tab 1 Infinite Pan & Zoom Canvas (InteractiveViewer + CustomPainter + Dot Voting + Voice FAB)',
    language: 'dart',
    content: brainstormCanvasDart,
  },
  {
    path: 'lib/features/canvas/presentation/widgets/sticky_note_widget.dart',
    folder: 'lib/features/canvas/presentation/widgets',
    fileName: 'sticky_note_widget.dart',
    phase: 3,
    role: 'Draggable color-coded sticky note with audio playback & promote-to-task actions',
    language: 'dart',
    content: stickyNoteWidgetDart,
  },
  {
    path: 'lib/features/canvas/domain/voice_dump_controller.dart',
    folder: 'lib/features/canvas/domain',
    fileName: 'voice_dump_controller.dart',
    phase: 3,
    role: 'Zero-cost on-device speech_to_text + 24kbps AAC/Opus recorder + just_audio playback',
    language: 'dart',
    content: voiceDumpControllerDart,
  },
  {
    path: 'lib/features/chat/presentation/chat_room_screen.dart',
    folder: 'lib/features/chat/presentation',
    fileName: 'chat_room_screen.dart',
    phase: 3,
    role: 'Tab 3 Contextual Group Chat Room with @mentions, replies & Turn-into-Task sheet',
    language: 'dart',
    content: chatRoomScreenDart,
  },
  {
    path: 'lib/features/chat/presentation/widgets/task_comments_sheet.dart',
    folder: 'lib/features/chat/presentation/widgets',
    fileName: 'task_comments_sheet.dart',
    phase: 3,
    role: 'Per-task mini comment thread modal bound to Drift watchTaskComments stream',
    language: 'dart',
    content: taskCommentsSheetDart,
  },
  {
    path: 'lib/features/workspace/presentation/workspace_shell_screen.dart',
    folder: 'lib/features/workspace/presentation',
    fileName: 'workspace_shell_screen.dart',
    phase: 3,
    role: 'Groups -> Vibe (in-between) -> Chat, Ideas, and To-Do NavigationBar shell',
    language: 'dart',
    content: workspaceShellScreenDart,
  },
  {
    path: 'lib/features/sync/data/supabase_fcm_transport.dart',
    folder: 'lib/features/sync/data',
    fileName: 'supabase_fcm_transport.dart',
    phase: 3,
    role: 'Zero-DB Supabase Realtime Broadcast + Firebase Cloud Messaging (FCM) wake-up adapter',
    language: 'dart',
    content: supabaseFcmTransportDart,
  },
  {
    path: 'lib/features/sync/data/websocket_transport.dart',
    folder: 'lib/features/sync/data',
    fileName: 'websocket_transport.dart',
    phase: 3,
    role: 'Concrete WebSocket MessageTransportService implementation wired to /ws relay',
    language: 'dart',
    content: websocketTransportDart,
  },
  {
    path: 'lib/features/tasks/presentation/execution_board_screen.dart',
    folder: 'lib/features/tasks/presentation',
    fileName: 'execution_board_screen.dart',
    phase: 2,
    role: 'Tab 2 Execution Board (List/Kanban toggle, Strict Ownership prompt, Nudge)',
    language: 'dart',
    content: executionBoardScreenDart,
  },
  {
    path: 'lib/features/tasks/presentation/widgets/kanban_board_view.dart',
    folder: 'lib/features/tasks/presentation/widgets',
    fileName: 'kanban_board_view.dart',
    phase: 2,
    role: '5-column horizontal Kanban with LongPressDraggable & DragTarget',
    language: 'dart',
    content: kanbanBoardViewDart,
  },
  {
    path: 'lib/features/tasks/presentation/widgets/simple_list_view.dart',
    folder: 'lib/features/tasks/presentation/widgets',
    fileName: 'simple_list_view.dart',
    phase: 2,
    role: 'Grouped checklist (Overdue, Today, Upcoming, Completed)',
    language: 'dart',
    content: simpleListViewDart,
  },
  {
    path: 'lib/features/tasks/presentation/widgets/ownership_prompt_sheet.dart',
    folder: 'lib/features/tasks/presentation/widgets',
    fileName: 'ownership_prompt_sheet.dart',
    phase: 2,
    role: 'Bottom sheet requiring 1 owner + deadline before To Do / Doing',
    language: 'dart',
    content: ownershipPromptSheetDart,
  },
  {
    path: 'lib/features/tasks/presentation/widgets/task_card.dart',
    folder: 'lib/features/tasks/presentation/widgets',
    fileName: 'task_card.dart',
    phase: 2,
    role: 'Material 3 task card with overdue alert highlight & 1-tap Poke/Nudge',
    language: 'dart',
    content: taskCardDart,
  },
  {
    path: 'lib/features/tasks/domain/task_grouping.dart',
    folder: 'lib/features/tasks/domain',
    fileName: 'task_grouping.dart',
    phase: 2,
    role: 'Pure bucket classification, overdue check, and 48h stagnation detector',
    language: 'dart',
    content: taskGroupingDart,
  },
  {
    path: 'lib/features/notifications/application/accountability_scheduler.dart',
    folder: 'lib/features/notifications/application',
    fileName: 'accountability_scheduler.dart',
    phase: 2,
    role: 'Workmanager + flutter_local_notifications (24h/2h alerts, 48h stagnation, overdue flags)',
    language: 'dart',
    content: accountabilitySchedulerDart,
  },
  {
    path: 'lib/features/notifications/presentation/persona_accountability_screen.dart',
    folder: 'lib/features/notifications/presentation',
    fileName: 'persona_accountability_screen.dart',
    phase: 2,
    role: 'Tab 4 Persona selector (Family, Hustle, Roast) & local escalation trigger',
    language: 'dart',
    content: personaScreenDart,
  },
  {
    path: 'lib/core/database/tables.dart',
    folder: 'lib/core/database',
    fileName: 'tables.dart',
    phase: 1,
    role: 'Complete Drift SQLite schema (8 tables + enums + per-field HLC columns)',
    language: 'dart',
    content: tablesDart,
  },
  {
    path: 'lib/core/database/app_database.dart',
    folder: 'lib/core/database',
    fileName: 'app_database.dart',
    phase: 1,
    role: 'Drift database class, WAL mode, indexes, watch() streams, Strict Ownership validation',
    language: 'dart',
    content: appDatabaseDart,
  },
  {
    path: 'lib/features/sync/application/sync_engine.dart',
    folder: 'lib/features/sync/application',
    fileName: 'sync_engine.dart',
    phase: 1,
    role: 'Outbox queuing, field-level LWW merge, append-only set merge, idempotency',
    language: 'dart',
    content: syncEngineDart,
  },
  {
    path: 'lib/features/sync/domain/hlc.dart',
    folder: 'lib/features/sync/domain',
    fileName: 'hlc.dart',
    phase: 1,
    role: 'Hybrid Logical Clock (wallMs:counter:nodeId) with lexicographical ordering',
    language: 'dart',
    content: hlcDart,
  },
  {
    path: 'lib/features/sync/domain/sync_event.dart',
    folder: 'lib/features/sync/domain',
    fileName: 'sync_event.dart',
    phase: 1,
    role: 'Versioned JSON SyncEvent packet serialization & deserialization',
    language: 'dart',
    content: syncEventDart,
  },
  {
    path: 'lib/features/sync/data/message_transport_service.dart',
    folder: 'lib/features/sync/data',
    fileName: 'message_transport_service.dart',
    phase: 1,
    role: 'Abstract ephemeral relay interface (Supabase Broadcast / FCM / WebSocket)',
    language: 'dart',
    content: messageTransportDart,
  },
  {
    path: 'lib/features/sync/presentation/sync_providers.dart',
    folder: 'lib/features/sync/presentation',
    fileName: 'sync_providers.dart',
    phase: 1,
    role: 'Riverpod providers for SyncEngine, transport state, and outbox stream',
    language: 'dart',
    content: syncProvidersDart,
  },
  {
    path: 'lib/core/providers/database_provider.dart',
    folder: 'lib/core/providers',
    fileName: 'database_provider.dart',
    phase: 1,
    role: 'Riverpod singleton AppDatabase & device/member identity overrides',
    language: 'dart',
    content: databaseProviderDart,
  },
  {
    path: 'lib/features/workspace/presentation/workspace_providers.dart',
    folder: 'lib/features/workspace/presentation',
    fileName: 'workspace_providers.dart',
    phase: 1,
    role: 'Reactive Drift watch() providers for workspaces and members',
    language: 'dart',
    content: workspaceProvidersDart,
  },
  {
    path: 'lib/features/canvas/presentation/canvas_providers.dart',
    folder: 'lib/features/canvas/presentation',
    fileName: 'canvas_providers.dart',
    phase: 1,
    role: 'Reactive Drift watch() providers for infinite canvas notes and dot votes',
    language: 'dart',
    content: canvasProvidersDart,
  },
  {
    path: 'lib/features/tasks/presentation/task_providers.dart',
    folder: 'lib/features/tasks/presentation',
    fileName: 'task_providers.dart',
    phase: 1,
    role: 'Reactive Drift watch() provider for execution board tasks',
    language: 'dart',
    content: taskProvidersDart,
  },
  {
    path: 'lib/features/chat/presentation/chat_providers.dart',
    folder: 'lib/features/chat/presentation',
    fileName: 'chat_providers.dart',
    phase: 1,
    role: 'Reactive Drift watch() providers for workspace room & task threads',
    language: 'dart',
    content: chatProvidersDart,
  },
  {
    path: 'lib/features/notifications/domain/persona_message_formatter.dart',
    folder: 'lib/features/notifications/domain',
    fileName: 'persona_message_formatter.dart',
    phase: 1,
    role: 'Offline notification persona copy formatter (Family, Hustle, Roast)',
    language: 'dart',
    content: personaFormatterDart,
  },
  {
    path: 'lib/main.dart',
    folder: 'lib',
    fileName: 'main.dart',
    phase: 1,
    role: 'Material 3 + Riverpod bootstrap wired to local Drift streams',
    language: 'dart',
    content: mainDart,
  },
  {
    path: 'pubspec.yaml',
    folder: '.',
    fileName: 'pubspec.yaml',
    phase: 1,
    role: 'Dependencies: flutter_riverpod, drift, uuid, speech_to_text, workmanager',
    language: 'yaml',
    content: pubspecYaml,
  },
];
