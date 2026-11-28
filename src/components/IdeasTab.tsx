import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Heart,
  Maximize2,
  Mic,
  Pencil,
  Play,
  Plus,
  Square,
  Tag,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  archiveLocalStickyNote,
  castLocalVote,
  createLocalStickyNote,
  createLocalTask,
  editLocalStickyNote,
  moveLocalStickyNote,
} from '../sync/syncEngine';
import type { PeerDatabaseState, StickyNoteRow, SyncEvent } from '../sync/types';

interface IdeasTabProps {
  peer: PeerDatabaseState;
  workspaceId: string;
  onMutate: (nextState: PeerDatabaseState, event: SyncEvent) => void;
  onPromotedToBoard: () => void;
}

const STICKY_COLORS = ['#FEF08A', '#DBEAFE', '#DCFCE7', '#FCE7F3'];
const WORLD_WIDTH = 1600;
const WORLD_HEIGHT = 1000;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function playGentleAudioMemoChime(durationMs: number, onEnded: () => void): () => void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      const timer = setTimeout(onEnded, Math.min(durationMs, 1800));
      return () => clearTimeout(timer);
    }
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.48);

    const timer = setTimeout(() => {
      ctx.close().catch(() => {});
      onEnded();
    }, Math.min(durationMs, 1800));

    return () => {
      clearTimeout(timer);
      ctx.close().catch(() => {});
    };
  } catch {
    const timer = setTimeout(onEnded, 900);
    return () => clearTimeout(timer);
  }
}

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      resolve(typeof reader.result === 'string' ? reader.result : null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

export const IdeasTab: React.FC<IdeasTabProps> = ({
  peer,
  workspaceId,
  onMutate,
  onPromotedToBoard,
}) => {
  const [content, setContent] = useState('');
  const [selectedColor, setSelectedColor] = useState(STICKY_COLORS[0]);
  const [selectedClusterFilter, setSelectedClusterFilter] = useState<string>('all');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isVotingMode, setIsVotingMode] = useState(false);

  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const [draggingNote, setDraggingNote] = useState<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    dx: number;
    dy: number;
  } | null>(null);

  const [dropPrompt, setDropPrompt] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);

  const [editingNote, setEditingNote] = useState<{
    id: string;
    content: string;
    colorHex: string;
    clusterId: string;
  } | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [playingNoteId, setPlayingNoteId] = useState<string | null>(null);

  const recStartRef = useRef<number>(0);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const audioStopRef = useRef<(() => void) | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const allWorkspaceNotes = useMemo(
    () =>
      peer.stickyNotes.filter(
        (n) => n.workspaceId === workspaceId && !n.isArchived,
      ),
    [peer.stickyNotes, workspaceId],
  );

  const clusterTags = useMemo(() => {
    const set = new Set<string>();
    for (const n of allWorkspaceNotes) {
      if (n.clusterId && n.clusterId.trim()) {
        set.add(n.clusterId.trim());
      }
    }
    return Array.from(set).sort();
  }, [allWorkspaceNotes]);

  const notes = useMemo(() => {
    if (selectedClusterFilter === 'all') return allWorkspaceNotes;
    return allWorkspaceNotes.filter(
      (n) => (n.clusterId ?? '').trim() === selectedClusterFilter,
    );
  }, [allWorkspaceNotes, selectedClusterFilter]);

  const myVotesUsed = peer.votes.filter(
    (v) =>
      v.workspaceId === workspaceId &&
      v.sessionId === 'sess-1' &&
      v.memberId === peer.memberId,
  ).length;
  const votesRemaining = Math.max(0, 3 - myVotesUsed);

  useEffect(() => {
    return () => {
      if (recTimerRef.current) clearInterval(recTimerRef.current);
      if (audioStopRef.current) audioStopRef.current();
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!content.trim()) return;
    const col = allWorkspaceNotes.length % 3;
    const row = Math.floor(allWorkspaceNotes.length / 3);
    const res = createLocalStickyNote(peer, {
      workspaceId,
      content,
      colorHex: selectedColor,
      clusterId: selectedClusterFilter !== 'all' ? selectedClusterFilter : null,
      posX: 36 + col * 260,
      posY: 44 + row * 212,
    });
    setContent('');
    onMutate(res.nextState, res.event);
  };

  const handleVote = (noteId: string) => {
    setFeedback(null);
    try {
      const res = castLocalVote(peer, {
        workspaceId,
        stickyNoteId: noteId,
        sessionId: 'sess-1',
      });
      onMutate(res.nextState, res.event);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handlePromote = (noteId: string, noteText: string) => {
    const res = createLocalTask(peer, {
      workspaceId,
      title: noteText,
      status: 'backlog',
      sourceNoteId: noteId,
    });
    onMutate(res.nextState, res.event);
    onPromotedToBoard();
  };

  const handleArchiveNote = (noteId: string) => {
    const res = archiveLocalStickyNote(peer, {
      workspaceId,
      noteId,
    });
    onMutate(res.nextState, res.event);
  };

  const handleSaveEditNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNote || !editingNote.content.trim()) return;
    const res = editLocalStickyNote(peer, {
      workspaceId,
      noteId: editingNote.id,
      content: editingNote.content,
      colorHex: editingNote.colorHex,
      clusterId: editingNote.clusterId.trim() || null,
    });
    setEditingNote(null);
    onMutate(res.nextState, res.event);
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-sticky-card]')) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const worldX = Math.max(
      16,
      Math.min(WORLD_WIDTH - 240, (e.clientX - rect.left - pan.x) / zoom - 110),
    );
    const worldY = Math.max(
      16,
      Math.min(WORLD_HEIGHT - 190, (e.clientY - rect.top - pan.y) / zoom - 60),
    );
    setDropPrompt({ x: Math.round(worldX), y: Math.round(worldY), text: '' });
  };

  const handleConfirmDropPrompt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dropPrompt || !dropPrompt.text.trim()) return;
    const res = createLocalStickyNote(peer, {
      workspaceId,
      content: dropPrompt.text,
      colorHex: selectedColor,
      clusterId: selectedClusterFilter !== 'all' ? selectedClusterFilter : null,
      posX: dropPrompt.x,
      posY: dropPrompt.y,
    });
    setDropPrompt(null);
    onMutate(res.nextState, res.event);
  };

  const handleStartVoiceDump = async () => {
    if (isRecording) {
      await handleFinishVoiceDump();
      return;
    }
    setFeedback(null);
    setVoiceTranscript('');
    setRecordingSeconds(0);
    recStartRef.current = Date.now();
    mediaChunksRef.current = [];
    setIsRecording(true);

    recTimerRef.current = setInterval(() => {
      setRecordingSeconds((Date.now() - recStartRef.current) / 1000);
    }, 100);

    // Try real microphone MediaRecorder
    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (evt) => {
          if (evt.data && evt.data.size > 0) {
            mediaChunksRef.current.push(evt.data);
          }
        };
        recorder.start();
        mediaRecorderRef.current = recorder;
      } catch {
        mediaRecorderRef.current = null;
      }
    }

    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;

    if (SpeechCtor) {
      try {
        const recognition = new SpeechCtor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        recognition.onresult = (evt) => {
          const chunks: string[] = [];
          for (let i = 0; i < evt.results.length; i += 1) {
            chunks.push(evt.results[i][0].transcript);
          }
          setVoiceTranscript(chunks.join(' ').trim());
        };
        recognition.onerror = () => {};
        recognition.start();
        speechRef.current = recognition;
      } catch {
        speechRef.current = null;
      }
    }
  };

  const handleFinishVoiceDump = async () => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (speechRef.current) {
      try {
        speechRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      speechRef.current = null;
    }

    let audioDataUrl: string | null = null;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      audioDataUrl = await new Promise<string | null>((resolve) => {
        recorder.onstop = async () => {
          const blob = new Blob(mediaChunksRef.current, {
            type: recorder.mimeType || 'audio/webm',
          });
          resolve(blob.size > 0 ? await blobToDataUrl(blob) : null);
        };
        try {
          recorder.stop();
        } catch {
          resolve(null);
        }
      });
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }

    const elapsedMs = Math.max(1200, Date.now() - recStartRef.current);
    setIsRecording(false);

    const finalText =
      voiceTranscript.trim() ||
      `Voice idea (${(elapsedMs / 1000).toFixed(1)}s clip)`;

    const col = allWorkspaceNotes.length % 3;
    const row = Math.floor(allWorkspaceNotes.length / 3);
    const res = createLocalStickyNote(peer, {
      workspaceId,
      content: finalText,
      colorHex: '#DBEAFE',
      posX: 36 + col * 260,
      posY: 44 + row * 212,
      audioDurationMs: Math.round(elapsedMs),
      audioDataUrl,
    });
    setVoiceTranscript('');
    setRecordingSeconds(0);
    onMutate(res.nextState, res.event);
  };

  const handleTogglePlayClip = (note: StickyNoteRow) => {
    if (playingNoteId === note.id) {
      audioStopRef.current?.();
      audioStopRef.current = null;
      setPlayingNoteId(null);
      return;
    }
    audioStopRef.current?.();
    setPlayingNoteId(note.id);

    if (note.audioDataUrl) {
      const audio = new Audio(note.audioDataUrl);
      audio.onended = () => {
        setPlayingNoteId((curr) => (curr === note.id ? null : curr));
      };
      audio.onerror = () => {
        setPlayingNoteId((curr) => (curr === note.id ? null : curr));
      };
      audio.play().catch(() => {
        audioStopRef.current = playGentleAudioMemoChime(
          note.audioDurationMs ?? 1200,
          () => setPlayingNoteId((curr) => (curr === note.id ? null : curr)),
        );
      });
      audioStopRef.current = () => {
        audio.pause();
        audio.currentTime = 0;
      };
      return;
    }

    audioStopRef.current = playGentleAudioMemoChime(
      note.audioDurationMs ?? 1200,
      () => {
        setPlayingNoteId((curr) => (curr === note.id ? null : curr));
      },
    );
  };

  return (
    <div className="space-y-3.5">
      {/* Idea Drop Bar + Power Votes */}
      <form
        onSubmit={handleAddNote}
        className="system-panel flex flex-col gap-3 rounded-3xl p-3.5 sm:flex-row sm:items-center"
      >
        <div className="flex flex-1 items-center gap-2">
          <label htmlFor="idea-note-input" className="sr-only">
            Drop an idea
          </label>
          <input
            id="idea-note-input"
            type="text"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Drop a wild idea (+15 XP)..."
            className="min-h-[44px] min-w-0 flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          />
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-amber-400 px-5 py-2 font-display text-sm font-extrabold text-slate-950 shadow-xs transition-transform hover:bg-amber-300 active:scale-95 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Drop</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2.5 sm:justify-end">
          <div className="flex items-center gap-1.5">
            {STICKY_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Sticky color ${hex}`}
                onClick={() => setSelectedColor(hex)}
                className={`h-7 w-7 rounded-full transition-transform ${
                  selectedColor === hex
                    ? 'scale-110 ring-2 ring-sky-500 ring-offset-2 ring-offset-white'
                    : 'ring-1 ring-slate-300'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsVotingMode((v) => !v)}
            aria-pressed={isVotingMode}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition-transform active:scale-95 whitespace-nowrap shrink-0 ${
              isVotingMode
                ? 'bg-rose-500 text-white shadow-xs'
                : 'border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100'
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${isVotingMode ? 'fill-white' : 'fill-rose-500 text-rose-500'}`} />
            <span>{votesRemaining} votes</span>
          </button>
        </div>
      </form>

      {/* Cluster Group Filter Strip (when tags exist) */}
      {clusterTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500">
            <Tag className="h-3.5 w-3.5 text-sky-500" />
            <span>Clusters:</span>
          </span>
          <button
            type="button"
            onClick={() => setSelectedClusterFilter('all')}
            className={`min-h-[30px] rounded-full px-3 py-1 text-xs font-bold transition-colors ${
              selectedClusterFilter === 'all'
                ? 'bg-sky-500 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            All ({allWorkspaceNotes.length})
          </button>
          {clusterTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() =>
                setSelectedClusterFilter((curr) => (curr === tag ? 'all' : tag))
              }
              className={`min-h-[30px] rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                selectedClusterFilter === tag
                  ? 'bg-sky-500 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      {feedback && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900"
        >
          {feedback}
        </div>
      )}

      {/* Bright Sunlit Pokemon GO Idea Map */}
      <div
        ref={canvasRef}
        data-testid="infinite-whiteboard"
        onDoubleClick={handleCanvasDoubleClick}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('[data-sticky-card],[data-canvas-ui]')) {
            return;
          }
          setIsPanning(true);
          panStartRef.current = {
            x: e.clientX,
            y: e.clientY,
            panX: pan.x,
            panY: pan.y,
          };
        }}
        onPointerMove={(e) => {
          if (draggingNote) {
            setDraggingNote((prev) =>
              prev
                ? {
                    ...prev,
                    dx: (e.clientX - prev.startClientX) / zoom,
                    dy: (e.clientY - prev.startClientY) / zoom,
                  }
                : null,
            );
            return;
          }
          if (isPanning && panStartRef.current) {
            const dx = e.clientX - panStartRef.current.x;
            const dy = e.clientY - panStartRef.current.y;
            setPan({
              x: panStartRef.current.panX + dx,
              y: panStartRef.current.panY + dy,
            });
          }
        }}
        onPointerUp={() => {
          if (draggingNote) {
            const nextX = Math.max(12, Math.min(WORLD_WIDTH - 240, draggingNote.origX + draggingNote.dx));
            const nextY = Math.max(12, Math.min(WORLD_HEIGHT - 190, draggingNote.origY + draggingNote.dy));
            const movedId = draggingNote.id;
            const movedDistance = Math.hypot(draggingNote.dx, draggingNote.dy);
            setDraggingNote(null);

            if (movedDistance > 4) {
              const res = moveLocalStickyNote(peer, {
                workspaceId,
                noteId: movedId,
                posX: nextX,
                posY: nextY,
              });
              onMutate(res.nextState, res.event);
            }
          }
          setIsPanning(false);
          panStartRef.current = null;
        }}
        className={`relative h-[460px] w-full overflow-hidden rounded-3xl border border-sky-200 bg-[#EFF6FF] shadow-md select-none sm:h-[520px] ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={{
          backgroundImage: 'radial-gradient(rgba(14, 165, 233, 0.25) 1.4px, transparent 1.4px)',
          backgroundSize: `${28 * zoom}px ${28 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        {/* Subtle Sunlit Pokemon GO Radar Rings */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 600"
          className="pointer-events-none absolute left-1/2 top-1/2 h-[540px] w-[540px] -translate-x-1/2 -translate-y-1/2 opacity-30"
        >
          <circle cx="300" cy="300" r="110" fill="none" stroke="#0EA5E9" strokeWidth="1.2" strokeDasharray="6 6" />
          <circle cx="300" cy="300" r="200" fill="none" stroke="#0EA5E9" strokeWidth="1.2" />
          <circle cx="300" cy="300" r="285" fill="none" stroke="#38BDF8" strokeWidth="1.2" strokeDasharray="4 8" />
        </svg>

        {/* Zoom Controls */}
        <div
          data-canvas-ui="true"
          className="absolute right-3 top-3 z-20 inline-flex items-center gap-0.5 rounded-full border border-slate-200 bg-white/95 p-1 shadow-xs backdrop-blur-xs"
        >
          <button
            type="button"
            aria-label="Zoom out canvas"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[40px] text-center font-mono text-[11px] font-bold text-sky-600 tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in canvas"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Reset canvas view"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          style={{
            width: WORLD_WIDTH,
            height: WORLD_HEIGHT,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
          className="relative"
        >
          {notes.map((note, idx) => {
            const voteCount = peer.votes.filter(
              (v) => v.stickyNoteId === note.id,
            ).length;
            const author =
              peer.members.find((m) => m.id === note.authorId)?.displayName ??
              'Friend';
            const isBeingDragged = draggingNote?.id === note.id;
            const baseLeft = Number.isFinite(note.posX)
              ? note.posX
              : 36 + (idx % 3) * 260;
            const baseTop = Number.isFinite(note.posY)
              ? note.posY
              : 44 + Math.floor(idx / 3) * 212;
            const left = isBeingDragged ? baseLeft + draggingNote.dx : baseLeft;
            const top = isBeingDragged ? baseTop + draggingNote.dy : baseTop;

            return (
              <div
                key={note.id}
                data-sticky-card="true"
                onPointerDown={(e) => {
                  if (
                    isVotingMode ||
                    (e.target as HTMLElement).closest('button')
                  ) {
                    return;
                  }
                  e.stopPropagation();
                  setDraggingNote({
                    id: note.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: baseLeft,
                    origY: baseTop,
                    dx: 0,
                    dy: 0,
                  });
                }}
                onClick={() => {
                  if (isVotingMode) handleVote(note.id);
                }}
                style={{
                  left,
                  top,
                  backgroundColor: note.colorHex || '#FEF08A',
                }}
                className={`absolute flex min-h-[168px] w-[228px] flex-col justify-between rounded-3xl p-4 shadow-md ring-1 transition-shadow ${
                  isVotingMode
                    ? 'cursor-pointer ring-2 ring-rose-500'
                    : 'cursor-grab ring-slate-900/10 active:cursor-grabbing'
                } ${isBeingDragged ? 'z-30 scale-[1.03] shadow-xl' : 'z-10'}`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1 text-xs font-bold text-slate-700">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">{author.split(' ')[0]}</span>
                      {note.clusterId && (
                        <span className="truncate rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                          #{note.clusterId}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {note.promotedTaskId && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-700">
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`Edit idea ${note.content}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingNote({
                            id: note.id,
                            content: note.content,
                            colorHex: note.colorHex || '#FEF08A',
                            clusterId: note.clusterId ?? '',
                          });
                        }}
                        className="flex h-6 w-6 items-center justify-center rounded-full bg-white/75 text-slate-700 hover:bg-white"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Archive idea ${note.content}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleArchiveNote(note.id);
                        }}
                        className="flex h-6 w-6 items-center justify-center rounded-full bg-white/75 text-slate-600 hover:bg-white hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <p className="mt-2 font-display text-sm font-extrabold leading-snug text-slate-900">
                    {note.content}
                  </p>

                  {note.audioDurationMs && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePlayClip(note);
                      }}
                      className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-slate-900 shadow-xs hover:bg-white"
                    >
                      {playingNoteId === note.id ? (
                        <Square className="h-3 w-3 fill-rose-600 text-rose-600" />
                      ) : (
                        <Play className="h-3 w-3 fill-slate-900 text-slate-900" />
                      )}
                      <span className="font-mono tabular-nums">
                        {(note.audioDurationMs / 1000).toFixed(1)}s
                      </span>
                    </button>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    aria-label={`Vote for ${note.content}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleVote(note.id);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-extrabold text-slate-900 shadow-xs transition-transform hover:bg-white active:scale-95"
                  >
                    <Heart className="h-3.5 w-3.5 fill-rose-500 text-rose-500" />
                    <span className="font-mono tabular-nums">{voteCount}</span>
                  </button>

                  {!note.promotedTaskId && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePromote(note.id, note.content);
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-slate-900 px-3 py-1 text-xs font-extrabold text-white transition-transform hover:bg-sky-600 active:scale-95"
                    >
                      <span>Make To-Do</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Double-tap / double-click drop modal */}
        {dropPrompt && (
          <div
            data-canvas-ui="true"
            className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
          >
            <form
              onSubmit={handleConfirmDropPrompt}
              className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl"
            >
              <h2 className="font-display text-base font-extrabold text-slate-900">
                Capture Idea (+15 XP)
              </h2>
              <input
                autoFocus
                type="text"
                value={dropPrompt.text}
                onChange={(e) =>
                  setDropPrompt((p) => (p ? { ...p, text: e.target.value } : null))
                }
                placeholder="Type an idea..."
                className="mt-3 min-h-[44px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setDropPrompt(null)}
                  className="min-h-[42px] flex-1 rounded-full bg-slate-100 text-xs font-bold text-slate-600 hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] flex-1 rounded-full bg-amber-400 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
                >
                  Drop Idea
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Edit Sticky Note Modal */}
        {editingNote && (
          <div
            data-canvas-ui="true"
            role="dialog"
            aria-modal="true"
            aria-label="Edit idea"
            className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
          >
            <form
              onSubmit={handleSaveEditNote}
              className="w-full max-w-sm space-y-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-extrabold text-slate-900">
                  Edit Idea
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingNote(null)}
                  aria-label="Close edit idea"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <textarea
                rows={3}
                value={editingNote.content}
                onChange={(e) =>
                  setEditingNote((prev) =>
                    prev ? { ...prev, content: e.target.value } : null,
                  )
                }
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
              />
              <div>
                <label
                  htmlFor="edit-note-cluster"
                  className="mb-1 block text-xs font-bold text-slate-600"
                >
                  Cluster tag (optional)
                </label>
                <input
                  id="edit-note-cluster"
                  type="text"
                  value={editingNote.clusterId}
                  onChange={(e) =>
                    setEditingNote((prev) =>
                      prev ? { ...prev, clusterId: e.target.value } : null,
                    )
                  }
                  placeholder="e.g., Launch, Trip, Kitchen"
                  className="min-h-[40px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                {STICKY_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color ${hex}`}
                    onClick={() =>
                      setEditingNote((prev) =>
                        prev ? { ...prev, colorHex: hex } : null,
                      )
                    }
                    className={`h-7 w-7 rounded-full ${
                      editingNote.colorHex === hex
                        ? 'ring-2 ring-sky-500 ring-offset-2'
                        : 'ring-1 ring-slate-300'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingNote(null)}
                  className="min-h-[42px] flex-1 rounded-full bg-slate-100 text-xs font-bold text-slate-600 hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] flex-1 rounded-full bg-sky-500 text-xs font-extrabold text-white hover:bg-sky-600"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Sunny Floating Voice Capture Button */}
        <div
          data-canvas-ui="true"
          className="absolute bottom-4 right-4 z-20 flex flex-col items-end gap-2"
        >
          {isRecording && (
            <div className="max-w-xs rounded-2xl border border-rose-200 bg-white px-4 py-3 text-xs text-slate-900 shadow-lg">
              <div className="font-mono font-bold text-rose-600">
                Listening · {recordingSeconds.toFixed(1)}s
              </div>
              <input
                aria-label="Edit voice transcript"
                type="text"
                value={voiceTranscript}
                onChange={(e) => setVoiceTranscript(e.target.value)}
                placeholder="Speak or type here..."
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
              />
            </div>
          )}

          <button
            type="button"
            onClick={handleStartVoiceDump}
            className={`inline-flex min-h-[48px] items-center gap-2 rounded-full px-5 py-2.5 font-display text-sm font-extrabold shadow-lg transition-transform active:scale-95 ${
              isRecording
                ? 'bg-rose-500 text-white hover:bg-rose-600'
                : 'bg-sky-500 text-white hover:bg-sky-600'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="h-4 w-4 fill-white" />
                <span>Save Voice</span>
              </>
            ) : (
              <>
                <Mic className="h-4 w-4" />
                <span>Speak Idea</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
