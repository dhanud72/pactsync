import 'package:flutter/material.dart';

import '../../../../core/database/tables.dart';

/// Draggable sticky note positioned on the infinite brainstorm whiteboard.
class StickyNoteWidget extends StatefulWidget {
  const StickyNoteWidget({
    super.key,
    required this.note,
    required this.authorName,
    required this.voteCount,
    required this.isVotingMode,
    required this.isPlayingAudio,
    required this.onMoveEnd,
    required this.onTapVote,
    required this.onTogglePlayAudio,
    required this.onLongPressActions,
  });

  final StickyNoteRow note;
  final String authorName;
  final int voteCount;
  final bool isVotingMode;
  final bool isPlayingAudio;
  final void Function(double nextX, double nextY) onMoveEnd;
  final VoidCallback onTapVote;
  final VoidCallback onTogglePlayAudio;
  final VoidCallback onLongPressActions;

  @override
  State<StickyNoteWidget> createState() => _StickyNoteWidgetState();
}

class _StickyNoteWidgetState extends State<StickyNoteWidget> {
  double _dragDx = 0;
  double _dragDy = 0;

  Color _parseColor(String hex) {
    final cleaned = hex.replaceFirst('#', '');
    final value = int.tryParse('FF$cleaned', radix: 16);
    return value != null ? Color(value) : const Color(0xFFFEF08A);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final bg = _parseColor(widget.note.colorHex);
    final isPromoted = widget.note.promotedTaskId != null;

    return Positioned(
      left: widget.note.posX + _dragDx,
      top: widget.note.posY + _dragDy,
      child: GestureDetector(
        onPanUpdate: widget.isVotingMode
            ? null
            : (details) {
                setState(() {
                  _dragDx += details.delta.dx;
                  _dragDy += details.delta.dy;
                });
              },
        onPanEnd: widget.isVotingMode
            ? null
            : (_) {
                final nextX = (widget.note.posX + _dragDx).clamp(16.0, 2540.0);
                final nextY = (widget.note.posY + _dragDy).clamp(16.0, 1780.0);
                setState(() {
                  _dragDx = 0;
                  _dragDy = 0;
                });
                widget.onMoveEnd(nextX, nextY);
              },
        onTap: widget.isVotingMode ? widget.onTapVote : null,
        onLongPress: widget.onLongPressActions,
        child: Material(
          elevation: _dragDx != 0 || _dragDy != 0 ? 6 : 2,
          color: bg,
          borderRadius: BorderRadius.circular(20),
          shadowColor: Colors.black.withValues(alpha: 0.14),
          child: Container(
            width: 210,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(20),
              border: Border.all(
                color: widget.isVotingMode
                    ? theme.colorScheme.primary
                    : Colors.black.withValues(alpha: 0.08),
                width: widget.isVotingMode ? 2 : 1,
              ),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        widget.authorName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: Colors.black54,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    if (isPromoted)
                      const Icon(
                        Icons.check_circle_rounded,
                        size: 16,
                        color: Color(0xFF047857),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  widget.note.content,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: const Color(0xFF0F172A),
                    fontWeight: FontWeight.w600,
                    height: 1.32,
                  ),
                ),
                if (widget.note.audioDurationMs != null) ...[
                  const SizedBox(height: 10),
                  InkWell(
                    borderRadius: BorderRadius.circular(999),
                    onTap: widget.onTogglePlayAudio,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 5,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.8),
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            widget.isPlayingAudio
                                ? Icons.stop_rounded
                                : Icons.play_arrow_rounded,
                            size: 16,
                            color: const Color(0xFF2563EB),
                          ),
                          const SizedBox(width: 4),
                          Text(
                            '${(widget.note.audioDurationMs! / 1000).toStringAsFixed(1)}s clip',
                            style: theme.textTheme.labelSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                              color: const Color(0xFF1E293B),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                Row(
                  children: [
                    InkWell(
                      borderRadius: BorderRadius.circular(10),
                      onTap: widget.onTapVote,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.78),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.thumb_up_alt_rounded,
                              size: 13,
                              color: Color(0xFF2563EB),
                            ),
                            const SizedBox(width: 4),
                            Text(
                              '${widget.voteCount}',
                              style: theme.textTheme.labelSmall?.copyWith(
                                fontWeight: FontWeight.w800,
                                color: const Color(0xFF0F172A),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const Spacer(),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      tooltip: 'Note actions',
                      onPressed: widget.onLongPressActions,
                      icon: const Icon(
                        Icons.more_horiz_rounded,
                        size: 18,
                        color: Colors.black54,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
