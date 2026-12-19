import type { AudioPlayback, AudioProgress, LiveAudio } from '@ws/shared';
import { YouTubeSound } from './youtube';

/** Звичайний аудіофайл або музика з YouTube — однаковий набір дій. */
type Sound = Pick<HTMLAudioElement, 'currentTime' | 'duration' | 'paused' | 'volume'> & {
  play(): Promise<void>;
  pause(): void;
  onended: (() => void) | null;
  onerror: (() => void) | null;
};

/** Звідки грає музика: для порівняння «той самий трек чи інший». */
const sourceOf = (cue: LiveAudio) => (cue.youtubeId ? `yt:${cue.youtubeId}` : cue.url);

const TICK_MS = 50;
/** Мінімальне згасання, щоб не було клацання. */
const MIN_FADE = 0.15;

/** Гучність поблизу кінця треку: плавне згасання перед точкою `end`. */
export function tailGain(time: number, end: number, fadeOut: number, loop: boolean): number {
  if (loop || fadeOut <= 0 || !Number.isFinite(end)) return 1;
  return Math.min(1, Math.max(0, (end - time) / fadeOut));
}

/** Один звук: елемент <audio> з власною плавною гучністю. */
class Voice {
  readonly el: Sound;
  gain = 0;
  target = 0;
  private rate = Infinity;
  ended = false;
  blocked = false;
  failed = false;
  /** Затих і більше не потрібен. */
  released = false;

  constructor(
    public cue: LiveAudio,
    readonly itemId: string,
  ) {
    if (cue.youtubeId) {
      this.el = new YouTubeSound(cue.youtubeId);
    } else {
      const audio = new Audio(cue.url);
      audio.preload = 'auto';
      this.el = audio as unknown as Sound;
    }
    this.el.onerror = () => (this.failed = true);
    this.el.onended = () => this.finish();
  }

  get end(): number {
    const d = this.el.duration;
    const full = Number.isFinite(d) ? d : (this.cue.duration ?? Infinity);
    return this.cue.end === null ? full : Math.min(this.cue.end, full);
  }

  fadeTo(target: number, seconds: number): void {
    this.target = target;
    this.rate = 1 / Math.max(MIN_FADE, seconds);
  }

  seek(time: number): void {
    this.ended = false;
    this.el.currentTime = time;
  }

  play(): void {
    if (!this.el.paused || this.ended || this.released) return;
    this.el
      .play()
      .then(() => (this.blocked = false))
      .catch((err: DOMException) => {
        if (err.name === 'NotAllowedError') this.blocked = true;
      });
  }

  finish(): void {
    if (this.cue.loop && !this.released) {
      this.seek(this.cue.start);
      this.play();
    } else {
      this.ended = true;
      this.el.pause();
    }
  }

  tick(master: number, seconds: number): void {
    const step = this.rate * seconds;
    const diff = this.target - this.gain;
    this.gain += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
    if (!this.el.paused && this.el.currentTime >= this.end - 0.03) this.finish();
    const tail = tailGain(this.el.currentTime, this.end, this.cue.fadeOut, this.cue.loop);
    this.el.volume = Math.min(1, Math.max(0, this.gain * this.cue.volume * master * tail));
    if (this.target === 0 && this.gain === 0 && !this.el.paused) this.el.pause();
  }

  dispose(): void {
    this.released = true;
    this.el.onended = null;
    this.el.onerror = null;
    this.el.pause();
    if (this.el instanceof YouTubeSound) this.el.dispose();
    else {
      const audio = this.el as unknown as HTMLAudioElement;
      audio.removeAttribute('src');
      audio.load();
    }
  }
}

/**
 * Музика показу. Живе окремо від слайдів: перемикання слайда її не чіпає, а новий трек
 * плавно змінює попередній.
 */
export class AudioPlayer {
  private voice: Voice | null = null;
  private fading: Voice[] = [];
  private seq = -1;
  private state: AudioPlayback | null = null;
  private hold = false;
  private timer: ReturnType<typeof setInterval>;
  private last = performance.now();
  private lastReport = 0;

  constructor(
    private readonly report: (p: AudioProgress) => void,
    private readonly storageKey: string,
  ) {
    this.timer = setInterval(() => this.tick(), TICK_MS);
    window.addEventListener('pointerdown', this.retry);
    window.addEventListener('keydown', this.retry);
  }

  /** @param hold тимчасово притишити (на екрані відео зі звуком). */
  sync(state: AudioPlayback, cue: LiveAudio | null, hold: boolean): void {
    const first = this.state === null;
    this.state = state;
    this.hold = hold;

    if (!state.itemId || !cue) {
      this.release();
      this.seq = state.seq;
      return;
    }
    if (
      !this.voice ||
      this.voice.itemId !== state.itemId ||
      sourceOf(this.voice.cue) !== sourceOf(cue)
    ) {
      this.release();
      this.voice = new Voice(cue, state.itemId);
      const saved = first ? this.restore(state) : null;
      this.voice.seek(saved ?? state.seekTo ?? cue.start);
    } else {
      this.voice.cue = cue;
      if (state.seq !== this.seq && state.seekTo !== null) this.voice.seek(state.seekTo);
    }
    this.seq = state.seq;
    this.apply();
  }

  destroy(): void {
    clearInterval(this.timer);
    window.removeEventListener('pointerdown', this.retry);
    window.removeEventListener('keydown', this.retry);
    for (const v of this.fading) v.dispose();
    this.voice?.dispose();
    this.voice = null;
    this.fading = [];
  }

  private apply(): void {
    const { voice, state } = this;
    if (!voice || !state) return;
    if (state.playing && !this.hold) {
      voice.fadeTo(1, voice.cue.fadeIn);
      voice.play();
    } else {
      voice.fadeTo(0, this.hold ? 0.6 : 0.3);
    }
  }

  /** Поточний трек плавно затихає й прибирається. */
  private release(): void {
    if (!this.voice) return;
    this.voice.fadeTo(0, this.voice.cue.fadeOut);
    this.fading.push(this.voice);
    this.voice = null;
  }

  private retry = (): void => {
    if (this.voice?.blocked) this.voice.play();
  };

  private tick(): void {
    const now = performance.now();
    const seconds = (now - this.last) / 1000;
    this.last = now;
    const master = this.state?.volume ?? 1;
    this.voice?.tick(master, seconds);
    this.fading = this.fading.filter((v) => {
      v.tick(master, seconds);
      if (v.gain > 0 && !v.el.paused) return true;
      v.dispose();
      return false;
    });
    if (this.voice && now - this.lastReport > 250) {
      this.lastReport = now;
      this.emit(this.voice);
    }
  }

  private emit(voice: Voice): void {
    const time = voice.el.currentTime || 0;
    this.report({
      itemId: voice.itemId,
      time,
      duration: Number.isFinite(voice.el.duration) ? voice.el.duration : (voice.cue.duration ?? 0),
      paused: voice.el.paused,
      ended: voice.ended,
      soundBlocked: voice.blocked,
      error: voice.failed,
    });
    try {
      sessionStorage.setItem(
        this.storageKey,
        JSON.stringify({ itemId: voice.itemId, seq: this.seq, time }),
      );
    } catch {
      // сховище недоступне
    }
  }

  /** Після перезавантаження екрана музика продовжується з того ж місця. */
  private restore(state: AudioPlayback): number | null {
    try {
      const saved = JSON.parse(sessionStorage.getItem(this.storageKey) ?? 'null') as {
        itemId: string;
        seq: number;
        time: number;
      } | null;
      return saved && saved.itemId === state.itemId && saved.seq === state.seq ? saved.time : null;
    } catch {
      return null;
    }
  }
}
