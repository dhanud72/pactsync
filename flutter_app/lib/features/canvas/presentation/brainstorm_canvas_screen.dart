import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/database/tables.dart';
import '../../../../core/providers/database_provider.dart';
import '../../../sync/presentation/sync_providers.dart';
import '../../../workspace/presentation/workspace_providers.dart';
import '../../domain/voice_dump_controller.dart';
import '../canvas_providers.dart';
import 'sticky_note_widget.dart';

/// Tab 1: Infinite Pan & Zoom Brainstorm Canvas with Sticky Notes, Dot Voting,
/// offline Voice Dump capture, and Promote-to-Task actions.
class BrainstormCanvasScreen extends ConsumerStatefulWidget {
  const BrainstormCanvasScreen({
    super.key,
    required this.workspaceId,
    this.onPromotedToBoard,
  });

  final String workspaceId;
  final VoidCallback? onPromotedToBoard;

  @override
  ConsumerState<BrainstormCanvasScreen> createState() =>
      _BrainstormCanvasScreenState();
}

class _BrainstormCanvasScreenState
    extends ConsumerState<BrainstormCanvasScreen> {
  static const double _canvasWidth = 2800;
  static const double _canvasHeight = 2000;
  static const String _activeVoteSessionId = 'sess-1';
  static const List<String> _paletteHex = [
    '#FEF3C7',
    '#DBEAFE',
    '#DCFCE7',
    '#FCE7F3',
  ];

  final TransformationController _transformController =
      TransformationController();
  final VoiceDumpController _voiceController = VoiceDumpController();

  bool _isVotingMode = false;
  Offset? _lastDoubleTapScenePos;

  @override
  void dispose() {
    _transformController.dispose();
    _voiceController.dispose();
    super.dispose();
  }

  Future<void> _createNoteAt(Offset sceneOffset) async {
    final controller = TextEditingController();
    String selectedColor = _paletteHex.first;

    final result = await showModalBottomSheet<({String text, String color})>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) => Padding(
          padding: EdgeInsets.fromLTRB(
            20,
            4,
            20,
            MediaQuery.of(ctx).viewInsets.bottom + 24,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'New Sticky Note',
                style: Theme.of(ctx).textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: controller,
                autofocus: true,
                maxLines: 3,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  hintText: 'Drop an idea onto the canvas...',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: _paletteHex.map((hex) {
                  final color = Color(
                    int.parse('FF${hex.replaceFirst('#', '')}', radix: 16),
                  );
                  final isSelected = selectedColor == hex;
                  return Padding(
                    padding: const EdgeInsets.only(right: 10),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(999),
                      onTap: () => setSheetState(() => selectedColor = hex),
                      child: Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(
                          color: color,
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: isSelected
                                ? Colors.black87
                                : Colors.black12,
                            width: isSelected ? 2.5 : 1,
                          ),
                        ),
                      ),
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: FilledButton(
                  onPressed: () {
                    final text = controller.text.trim();
                    if (text.isNotEmpty) {
                      Navigator.of(ctx).pop((text: text, color: selectedColor));
                    }
                  },
                  child: const Text('Stick Idea'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    controller.dispose();

    if (result == null) return;
    await ref.read(syncEngineProvider).createStickyNote(
          workspaceId: widget.workspaceId,
          content: result.text,
          colorHex: result.color,
          posX: sceneOffset.dx.clamp(24.0, _canvasWidth - 240),
          posY: sceneOffset.dy.clamp(24.0, _canvasHeight - 200),
        );
  }

  Future<void> _castVote(String noteId) async {
    final ok = await ref.read(syncEngineProvider).castDotVote(
          workspaceId: widget.workspaceId,
          stickyNoteId: noteId,
          sessionId: _activeVoteSessionId,
        );
    if (!ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('All 3 dot-vote tokens used for this session.'),
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }

  Future<void> _showNoteActions(StickyNoteRow note) async {
    await showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (note.promotedTaskId == null)
              ListTile(
                leading: const Icon(Icons.playlist_add_check_rounded),
                title: const Text('Promote to Task'),
                subtitle: const Text(
                  'Adds to Execution Board Backlog with a backlink',
                ),
                onTap: () async {
                  Navigator.of(ctx).pop();
                  await ref.read(syncEngineProvider).createTask(
                        workspaceId: widget.workspaceId,
                        title: note.content,
                        status: TaskStatus.backlog,
                        sourceNoteId: note.id,
                      );
                  if (mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Promoted sticky note to Board'),
                        behavior: SnackBarBehavior.floating,
                      ),
                    );
                    widget.onPromotedToBoard?.call();
                  }
                },
              ),
            ListTile(
              leading: const Icon(Icons.thumb_up_alt_outlined),
              title: const Text('Cast Dot-Vote'),
              onTap: () {
                Navigator.of(ctx).pop();
                _castVote(note.id);
              },
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _finishVoiceDump() async {
    final dump = await _voiceController.stopRecording();
    if (dump == null) return;

    final viewportCenter = _transformController.toScene(
      MediaQuery.of(context).size.center(Offset.zero),
    );
    await ref.read(syncEngineProvider).createStickyNote(
          workspaceId: widget.workspaceId,
          content: dump.transcript,
          colorHex: '#DBEAFE',
          posX: (viewportCenter.dx - 105).clamp(24.0, _canvasWidth - 240),
          posY: (viewportCenter.dy - 70).clamp(24.0, _canvasHeight - 200),
          audioLocalPath: dump.audioLocalPath,
          audioDurationMs: dump.durationMs,
        );
  }

  @override
  Widget build(BuildContext context) {
    final notesAsync = ref.watch(stickyNotesProvider(widget.workspaceId));
    final votesAsync = ref.watch(
      sessionVotesProvider(
        (workspaceId: widget.workspaceId, sessionId: _activeVoteSessionId),
      ),
    );
    final membersAsync =
        ref.watch(workspaceMembersProvider(widget.workspaceId));
    final localMemberId = ref.watch(localMemberIdProvider);

    final membersById = {
      for (final m in (membersAsync.valueOrNull ?? const <MemberRow>[]))
        m.id: m,
    };
    final votes = votesAsync.valueOrNull ?? const <VoteRow>[];
    final myVotesUsed =
        votes.where((v) => v.memberId == localMemberId).length;

    return Scaffold(
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
            child: Row(
              children: [
                FilterChip(
                  selected: _isVotingMode,
                  avatar: const Icon(Icons.how_to_vote_rounded, size: 18),
                  label: Text(
                    _isVotingMode
                        ? 'Voting (${3 - myVotesUsed}/3 left)'
                        : 'Dot Vote (${3 - myVotesUsed}/3)',
                  ),
                  onSelected: (val) => setState(() => _isVotingMode = val),
                ),
                const SizedBox(width: 8),
                OutlinedButton.icon(
                  onPressed: () {
                    final center = _transformController.toScene(
                      const Offset(180, 220),
                    );
                    _createNoteAt(center);
                  },
                  icon: const Icon(Icons.add_rounded, size: 18),
                  label: const Text('Note'),
                ),
                const Spacer(),
                IconButton(
                  tooltip: 'Reset canvas zoom',
                  onPressed: () {
                    _transformController.value = Matrix4.identity();
                  },
                  icon: const Icon(Icons.center_focus_strong_rounded),
                ),
              ],
            ),
          ),
          Expanded(
            child: notesAsync.when(
              loading: () =>
                  const Center(child: CircularProgressIndicator.adaptive()),
              error: (err, _) =>
                  Center(child: Text('Could not load canvas: $err')),
              data: (notes) {
                return GestureDetector(
                  onDoubleTapDown: (details) {
                    _lastDoubleTapScenePos =
                        _transformController.toScene(details.localPosition);
                  },
                  onDoubleTap: () {
                    if (_lastDoubleTapScenePos != null) {
                      _createNoteAt(_lastDoubleTapScenePos!);
                    }
                  },
                  child: InteractiveViewer(
                    transformationController: _transformController,
                    constrained: false,
                    minScale: 0.35,
                    maxScale: 2.2,
                    boundaryMargin: const EdgeInsets.all(200),
                    child: SizedBox(
                      width: _canvasWidth,
                      height: _canvasHeight,
                      child: Stack(
                        children: [
                          Positioned.fill(
                            child: CustomPaint(
                              painter: _DotGridPainter(),
                            ),
                          ),
                          for (final note in notes)
                            AnimatedBuilder(
                              animation: _voiceController,
                              builder: (context, _) => StickyNoteWidget(
                                key: ValueKey(note.id),
                                note: note,
                                authorName:
                                    membersById[note.authorId]?.displayName ??
                                        'Member',
                                voteCount: votes
                                    .where((v) => v.stickyNoteId == note.id)
                                    .length,
                                isVotingMode: _isVotingMode,
                                isPlayingAudio:
                                    _voiceController.playingNoteId == note.id,
                                onMoveEnd: (x, y) {
                                  ref.read(syncEngineProvider).moveStickyNote(
                                        workspaceId: widget.workspaceId,
                                        noteId: note.id,
                                        posX: x,
                                        posY: y,
                                        clusterId: note.clusterId,
                                      );
                                },
                                onTapVote: () => _castVote(note.id),
                                onTogglePlayAudio: () {
                                  final path = note.audioLocalPath;
                                  if (path != null) {
                                    _voiceController.togglePlayback(
                                      noteId: note.id,
                                      audioPath: path,
                                    );
                                  }
                                },
                                onLongPressActions: () =>
                                    _showNoteActions(note),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
      floatingActionButton: AnimatedBuilder(
        animation: _voiceController,
        builder: (context, _) {
          final recording = _voiceController.isRecording;
          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              if (recording)
                Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 10,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFF0F172A),
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Text(
                    _voiceController.liveTranscript.isEmpty
                        ? 'Listening offline...'
                        : _voiceController.liveTranscript,
                    style: const TextStyle(color: Colors.white, fontSize: 13),
                  ),
                ),
              GestureDetector(
                onLongPressStart: (_) => _voiceController.startRecording(),
                onLongPressEnd: (_) => _finishVoiceDump(),
                child: FloatingActionButton.extended(
                  heroTag: 'voice_dump_fab',
                  backgroundColor: recording
                      ? const Color(0xFFDC2626)
                      : Theme.of(context).colorScheme.primary,
                  foregroundColor: Colors.white,
                  onPressed: () {
                    if (recording) {
                      _finishVoiceDump();
                    } else {
                      _voiceController.startRecording();
                    }
                  },
                  icon: Icon(
                    recording ? Icons.stop_rounded : Icons.mic_rounded,
                  ),
                  label: Text(recording ? 'Tap to Finish' : 'Hold Voice Dump'),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _DotGridPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final bgPaint = Paint()..color = const Color(0xFFF8FAFC);
    canvas.drawRect(Offset.zero & size, bgPaint);

    final dotPaint = Paint()
      ..color = const Color(0xFFCBD5E1)
      ..strokeCap = StrokeCap.round
      ..strokeWidth = 2;

    const spacing = 32.0;
    for (double x = spacing; x < size.width; x += spacing) {
      for (double y = spacing; y < size.height; y += spacing) {
        canvas.drawCircle(Offset(x, y), 1.3, dotPaint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
