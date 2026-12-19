/** Програвач YouTube (IFrame API): відео й музика грають прямо з YouTube, без скачування. */

export type YouTubePlayer = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  setPlaybackRate(rate: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  destroy(): void;
};
type PlayerEvents = {
  onReady?: () => void;
  onStateChange?: (event: { data: number }) => void;
  onError?: () => void;
};
type YouTubeApi = {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      host: string;
      width: string;
      height: string;
      playerVars: Record<string, number | string>;
      events: PlayerEvents;
    },
  ) => YouTubePlayer;
};
type WindowWithYouTube = Window & { YT?: YouTubeApi; onYouTubeIframeAPIReady?: () => void };

/** Стани програвача. */
export const YT_ENDED = 0;
export const YT_PLAYING = 1;
export const YT_BUFFERING = 3;
export const isYouTubePlaying = (state: number) => state === YT_PLAYING || state === YT_BUFFERING;

export const youtubePoster = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

let api: Promise<YouTubeApi> | null = null;
function loadApi(): Promise<YouTubeApi> {
  api ??= new Promise<YouTubeApi>((resolve, reject) => {
    const w = window as WindowWithYouTube;
    if (w.YT?.Player) return resolve(w.YT);
    const previous = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(w.YT!);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      api = null; // немає інтернету — наступного разу спробуємо знову
      reject(new Error('YouTube недоступний'));
    };
    document.head.append(script);
  });
  return api;
}

/** Створює програвач усередині container; без кнопок YouTube, керування — лише з пульта. */
export async function createYouTubePlayer(
  container: HTMLElement,
  videoId: string,
  start: number,
  events: PlayerEvents,
): Promise<YouTubePlayer> {
  const YT = await loadApi();
  const target = document.createElement('div');
  container.append(target);
  return new YT.Player(target, {
    videoId,
    host: 'https://www.youtube-nocookie.com',
    width: '100%',
    height: '100%',
    playerVars: {
      autoplay: 0,
      controls: 0,
      disablekb: 1,
      fs: 0,
      iv_load_policy: 3,
      playsinline: 1,
      rel: 0,
      start: Math.floor(start),
    },
    events,
  });
}

/**
 * Музика з YouTube з тим самим набором дій, що й у звичайного аудіо (для плеєра показу).
 * Програвач стоїть за межами екрана: його не видно, але звук іде.
 */
export class YouTubeSound {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private player: YouTubePlayer | null = null;
  private state = -1;
  private wantPlay = false;
  private pendingSeek: number | null = null;
  private level = 1;
  private sentLevel = -1;
  private disposed = false;
  private readonly box: HTMLDivElement;

  constructor(videoId: string) {
    this.box = document.createElement('div');
    this.box.style.cssText =
      'position:fixed;left:-9999px;top:0;width:320px;height:180px;pointer-events:none';
    this.box.setAttribute('aria-hidden', 'true');
    document.body.append(this.box);
    let created: YouTubePlayer | null = null;
    createYouTubePlayer(this.box, videoId, 0, {
      onReady: () => {
        if (this.disposed || !created) return;
        this.player = created;
        this.volume = this.level;
        if (this.pendingSeek !== null) created.seekTo(this.pendingSeek, true);
        if (this.wantPlay) created.playVideo();
        else if (this.pendingSeek !== null) created.pauseVideo();
      },
      onStateChange: (event) => {
        this.state = event.data;
        if (event.data === YT_ENDED) this.onended?.();
      },
      onError: () => this.onerror?.(),
    })
      .then((player) => {
        created = player;
        if (this.disposed) player.destroy();
      })
      .catch(() => this.onerror?.());
  }

  get currentTime(): number {
    return this.player ? this.player.getCurrentTime() || 0 : (this.pendingSeek ?? 0);
  }
  set currentTime(seconds: number) {
    this.pendingSeek = seconds;
    this.player?.seekTo(seconds, true);
  }

  get duration(): number {
    const d = this.player?.getDuration() ?? 0;
    return d > 0 ? d : NaN;
  }

  get paused(): boolean {
    return !isYouTubePlaying(this.state);
  }

  get volume(): number {
    return this.level;
  }
  set volume(value: number) {
    this.level = value;
    // Команди йдуть у вікно YouTube повідомленнями — не шлемо однакові по 20 разів на секунду.
    if (!this.player || Math.abs(value - this.sentLevel) < 0.01) return;
    this.sentLevel = value;
    this.player.setVolume(Math.round(value * 100));
  }

  /** Відхиляється з NotAllowedError, якщо браузер не дав почати без кліку по сторінці. */
  play(): Promise<void> {
    this.wantPlay = true;
    this.player?.playVideo();
    return new Promise((resolve, reject) =>
      setTimeout(() => {
        if (!this.player || !this.wantPlay || isYouTubePlaying(this.state)) resolve();
        else reject(new DOMException('Потрібен клік по сторінці', 'NotAllowedError'));
      }, 2500),
    );
  }

  pause(): void {
    this.wantPlay = false;
    this.player?.pauseVideo();
  }

  dispose(): void {
    this.disposed = true;
    try {
      this.player?.destroy();
    } catch {
      // програвач уже прибрано
    }
    this.box.remove();
  }
}
