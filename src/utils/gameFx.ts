export type GameSoundKind =
  | 'pop'
  | 'vote'
  | 'quest_done'
  | 'nudge'
  | 'level_up';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function playGameSound(kind: GameSoundKind, enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const playTone = (
      freqStart: number,
      freqEnd: number,
      startOffset: number,
      duration: number,
      type: OscillatorType = 'triangle',
      peak = 0.07,
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now + startOffset);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, freqEnd),
        now + startOffset + duration,
      );
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.linearRampToValueAtTime(peak, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === 'pop') {
      playTone(440, 680, 0, 0.09, 'triangle', 0.06);
    } else if (kind === 'vote') {
      playTone(587.33, 880, 0, 0.11, 'sine', 0.06);
    } else if (kind === 'nudge') {
      playTone(523.25, 659.25, 0, 0.08, 'triangle', 0.06);
      playTone(659.25, 783.99, 0.08, 0.1, 'triangle', 0.05);
    } else if (kind === 'quest_done') {
      playTone(523.25, 523.25, 0, 0.09, 'triangle', 0.07);
      playTone(659.25, 659.25, 0.07, 0.09, 'triangle', 0.07);
      playTone(783.99, 1046.5, 0.14, 0.22, 'triangle', 0.08);
    } else if (kind === 'level_up') {
      playTone(523.25, 523.25, 0, 0.08, 'triangle', 0.08);
      playTone(659.25, 659.25, 0.07, 0.08, 'triangle', 0.08);
      playTone(783.99, 783.99, 0.14, 0.08, 'triangle', 0.08);
      playTone(1046.5, 1318.5, 0.21, 0.28, 'triangle', 0.09);
    }
  } catch {
    // Ignore audio context autoplay errors silently
  }
}
