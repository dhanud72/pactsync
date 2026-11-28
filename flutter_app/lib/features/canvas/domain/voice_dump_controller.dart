import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:just_audio/just_audio.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:speech_to_text/speech_to_text.dart';

/// Result of a single offline press-and-hold Voice Dump capture.
class VoiceDumpResult {
  const VoiceDumpResult({
    required this.transcript,
    required this.audioLocalPath,
    required this.durationMs,
  });

  final String transcript;
  final String? audioLocalPath;
  final int durationMs;
}

/// Coordinates zero-cost on-device speech-to-text ([SpeechToText]),
/// low-bitrate local AAC/Opus audio recording ([AudioRecorder] ~24kbps),
/// and local clip playback ([AudioPlayer]).
class VoiceDumpController extends ChangeNotifier {
  VoiceDumpController({
    SpeechToText? speech,
    AudioRecorder? recorder,
    AudioPlayer? player,
  })  : _speech = speech ?? SpeechToText(),
        _recorder = recorder ?? AudioRecorder(),
        _player = player ?? AudioPlayer();

  final SpeechToText _speech;
  final AudioRecorder _recorder;
  final AudioPlayer _player;

  bool _speechAvailable = false;
  bool _isRecording = false;
  String _liveTranscript = '';
  String? _currentRecordingPath;
  DateTime? _startedAt;
  String? _playingNoteId;

  bool get isRecording => _isRecording;
  String get liveTranscript => _liveTranscript;
  String? get playingNoteId => _playingNoteId;

  Future<bool> startRecording() async {
    if (_isRecording) return false;

    _liveTranscript = '';
    _startedAt = DateTime.now();

    if (!_speechAvailable) {
      _speechAvailable = await _speech.initialize(
        onError: (_) {},
        onStatus: (_) {},
      );
    }

    final hasMicPermission = await _recorder.hasPermission();
    if (!hasMicPermission && !_speechAvailable) {
      return false;
    }

    if (hasMicPermission) {
      final dir = await getApplicationDocumentsDirectory();
      final clipsDir = Directory(p.join(dir.path, 'voice_dumps'));
      if (!await clipsDir.exists()) {
        await clipsDir.create(recursive: true);
      }
      final filePath = p.join(
        clipsDir.path,
        'dump_${DateTime.now().millisecondsSinceEpoch}.m4a',
      );
      _currentRecordingPath = filePath;

      await _recorder.start(
        const RecordConfig(
          encoder: AudioEncoder.aacLc,
          bitRate: 24000,
          sampleRate: 16000,
          numChannels: 1,
        ),
        path: filePath,
      );
    }

    if (_speechAvailable) {
      await _speech.listen(
        listenOptions: SpeechListenOptions(
          partialResults: true,
          cancelOnError: false,
          listenMode: ListenMode.dictation,
        ),
        onResult: (result) {
          _liveTranscript = result.recognizedWords.trim();
          notifyListeners();
        },
      );
    }

    _isRecording = true;
    notifyListeners();
    return true;
  }

  Future<VoiceDumpResult?> stopRecording() async {
    if (!_isRecording) return null;

    final elapsedMs = _startedAt != null
        ? DateTime.now().difference(_startedAt!).inMilliseconds
        : 0;

    if (_speech.isListening) {
      await _speech.stop();
    }

    String? savedPath;
    if (await _recorder.isRecording()) {
      savedPath = await _recorder.stop();
    } else {
      savedPath = _currentRecordingPath;
    }

    _isRecording = false;
    final transcript = _liveTranscript.trim();
    _liveTranscript = '';
    _currentRecordingPath = null;
    _startedAt = null;
    notifyListeners();

    if (elapsedMs < 350 && transcript.isEmpty) {
      if (savedPath != null) {
        final file = File(savedPath);
        if (await file.exists()) {
          await file.delete();
        }
      }
      return null;
    }

    return VoiceDumpResult(
      transcript: transcript.isNotEmpty
          ? transcript
          : 'Voice memo (${(elapsedMs / 1000).toStringAsFixed(1)}s)',
      audioLocalPath: savedPath,
      durationMs: elapsedMs.clamp(500, 300000),
    );
  }

  Future<void> togglePlayback({
    required String noteId,
    required String audioPath,
  }) async {
    if (_playingNoteId == noteId) {
      await _player.stop();
      _playingNoteId = null;
      notifyListeners();
      return;
    }

    final file = File(audioPath);
    if (!await file.exists()) return;

    await _player.setFilePath(audioPath);
    _playingNoteId = noteId;
    notifyListeners();

    unawaited(
      _player.playerStateStream
          .firstWhere(
            (state) => state.processingState == ProcessingState.completed,
          )
          .then((_) {
        if (_playingNoteId == noteId) {
          _playingNoteId = null;
          notifyListeners();
        }
      }).catchError((_) {}),
    );

    await _player.play();
  }

  @override
  void dispose() {
    _speech.cancel();
    _recorder.dispose();
    _player.dispose();
    super.dispose();
  }
}
