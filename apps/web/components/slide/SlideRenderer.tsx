'use client';

/**
 * ЄДИНИЙ рендер слайда (розділ 4 і 8.2). Той самий компонент малює слайд на екрані
 * проектора, у прев'ю пульта, у мініатюрах і в PDF-експорті — тому оператор бачить
 * рівно те, що глядачі.
 *
 * Полотно фіксоване (1920×1080) і масштабується через transform: scale() під контейнер.
 * Шари: фон-медіа → overlay → текст.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  DEFAULT_VIDEO,
  MIN_FONT_SIZE,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  type LiveMode,
  type LiveSlide,
  type Theme,
  type VideoPlayback,
  type VideoProgress,
} from '@ws/shared';
import { cn } from '@/lib/utils';
import { YouTubeSlide } from './YouTubeSlide';

export type SlideMode = 'display' | 'preview' | 'thumb' | 'print';

type Props = {
  slide: LiveSlide | null;
  theme: Theme;
  mode: SlideMode;
  /** Спецстан екрана (розділ 8.3). За замовчуванням SLIDE. */
  liveMode?: LiveMode;
  logoUrl?: string | null;
  splashUrl?: string | null;
  /** Без фону — для OBS (browser source). */
  transparent?: boolean;
  /** Стан відтворення відео (керується з пульта); потрібен лише на екрані. */
  video?: VideoPlayback;
  /** Екран повідомляє хід відтворення відео. */
  onVideoProgress?: (progress: VideoProgress) => void;
  className?: string;
};

const FOOTER_SPACE = 64;

const fontStack = (family: string) => `'${family} Variable', '${family}', system-ui, sans-serif`;

/** Лічильник, що змінюється, коли довантажуються вебшрифти (після цього треба переміряти текст). */
function useFontsVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const fonts = document.fonts;
    const bump = () => setVersion((v) => v + 1);
    void fonts.ready.then(bump);
    fonts.addEventListener('loadingdone', bump);
    return () => fonts.removeEventListener('loadingdone', bump);
  }, []);
  return version;
}

/** Масштаб полотна під контейнер (contain). */
function useScale(mode: SlideMode) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(mode === 'print' ? 1 : 0);

  useLayoutEffect(() => {
    if (mode === 'print') return;
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) setScale(Math.min(width / SLIDE_WIDTH, height / SLIDE_HEIGHT));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mode]);

  return { ref, scale };
}

/** Crossfade між станами шару: старий гасне, новий проявляється. */
function Crossfade({ id, ms, children }: { id: string; ms: number; children: ReactNode }) {
  const [current, setCurrent] = useState({ id, node: children });
  const [previous, setPrevious] = useState<{ id: string; node: ReactNode } | null>(null);

  if (id !== current.id) {
    setPrevious(ms > 0 ? current : null);
    setCurrent({ id, node: children });
  }

  useEffect(() => {
    if (!previous) return;
    const timer = setTimeout(() => setPrevious(null), ms);
    return () => clearTimeout(timer);
  }, [previous, ms]);

  const animated = ms > 0 && previous !== null;
  return (
    <>
      {previous && (
        <div
          key={previous.id}
          className="absolute inset-0"
          style={{ animation: `ws-fade-out ${ms}ms ease-out both` }}
        >
          {previous.node}
        </div>
      )}
      <div
        key={id}
        className="absolute inset-0"
        style={animated ? { animation: `ws-fade-in ${ms}ms ease-out both` } : undefined}
      >
        {id === current.id ? children : current.node}
      </div>
    </>
  );
}

function Background({ theme, mode }: { theme: Theme; mode: SlideMode }) {
  const media = theme.bgMedia;
  const blur: CSSProperties =
    theme.bgBlur > 0 ? { filter: `blur(${theme.bgBlur}px)`, transform: 'scale(1.06)' } : {};
  // Відео грає лише на екрані; у прев'ю, мініатюрах і PDF — кадр-постер.
  const playVideo = media?.type === 'VIDEO' && mode === 'display';
  const still = media ? (media.type === 'VIDEO' ? media.thumbUrl : media.url) : null;
  const fit = theme.bgFit === 'contain' ? 'object-contain' : 'object-cover';

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ backgroundColor: theme.bgColor }}>
      {playVideo ? (
        <video
          src={media.url}
          poster={media.thumbUrl ?? undefined}
          autoPlay
          muted
          loop
          playsInline
          className={cn('absolute inset-0 size-full', fit)}
          style={blur}
        />
      ) : still ? (
        <img src={still} alt="" className={cn('absolute inset-0 size-full', fit)} style={blur} />
      ) : null}
      {media && theme.bgOverlay > 0 && (
        <div className="absolute inset-0 bg-black" style={{ opacity: theme.bgOverlay }} />
      )}
    </div>
  );
}

const SCREEN_SHADOW = '0 2px 4px rgba(0,0,0,.85), 0 6px 28px rgba(0,0,0,.6)';
/**
 * У PDF розмита тінь растеризується й виглядає як темні прямокутники, тому для друку
 * використовуємо кілька чітких зміщених копій — вони лишаються векторними в будь-якому переглядачі.
 */
const PRINT_SHADOW =
  '0 2px 0 rgba(0,0,0,.55), 0 4px 0 rgba(0,0,0,.3), 2px 3px 0 rgba(0,0,0,.2), -2px 3px 0 rgba(0,0,0,.2)';

function TextBlock({
  lines,
  prefixes,
  footer,
  footerSize = 22,
  theme,
  fontsVersion,
  print,
}: {
  lines: string[];
  /** Дрібні номери перед рядками (вірші Писання). */
  prefixes?: string[];
  footer?: string | null;
  footerSize?: number;
  theme: Theme;
  fontsVersion: number;
  print: boolean;
}) {
  const textRef = useRef<HTMLDivElement>(null);
  const text = lines.join('\n');

  const { paddingX, paddingY } = theme;
  const plateInset = theme.plate > 0 ? Math.round(theme.fontSize * 0.5) : 0;
  const footerSpace = footer ? FOOTER_SPACE + Math.max(0, footerSize - 22) * 1.5 : 0;
  const maxHeight = SLIDE_HEIGHT - 2 * paddingY - footerSpace - 2 * plateInset;
  const maxWidth =
    Math.round(((SLIDE_WIDTH - 2 * paddingX) * theme.textWidth) / 100) - 2 * plateInset;

  // Auto-fit: якщо текст не влазить або якийсь рядок пісні переноситься на два — зменшуємо
  // шрифт кроком 2px до мінімуму 36px. Рядок пісні на слайді має лишатися цілим.
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    // offsetHeight — у пікселях полотна, незалежно від CSS-масштабу контейнера.
    const wrapped = (size: number) =>
      Array.from(el.children).some(
        (child) => (child as HTMLElement).offsetHeight > size * theme.lineHeight * 1.5,
      );
    let size = theme.fontSize;
    el.style.fontSize = `${size}px`;
    while (
      size > MIN_FONT_SIZE &&
      (el.scrollHeight > maxHeight || el.scrollWidth > maxWidth || wrapped(size))
    ) {
      size -= 2;
      el.style.fontSize = `${size}px`;
    }
  }, [
    text,
    footer,
    maxHeight,
    maxWidth,
    theme.fontSize,
    theme.fontFamily,
    theme.fontWeight,
    theme.lineHeight,
    theme.uppercase,
    theme.letterSpacing,
    theme.textStroke,
    fontsVersion,
  ]);

  const justify = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[theme.vAlign];
  const alignSelf = { left: 'flex-start', center: 'center', right: 'flex-end' }[theme.textAlign];
  const shadow = theme.textShadow ? (print ? PRINT_SHADOW : SCREEN_SHADOW) : undefined;

  return (
    <div
      className="absolute inset-0 flex flex-col"
      style={{
        padding: `${paddingY}px ${paddingX}px`,
        paddingBottom: paddingY + footerSpace,
        justifyContent: justify,
        alignItems: alignSelf,
        color: theme.textColor,
        fontFamily: fontStack(theme.fontFamily),
        textShadow: shadow,
      }}
    >
      {/* Підкладка: напівпрозорий блок під текстом, щоб читалося на строкатому фоні. */}
      <div
        style={{
          width: `${theme.textWidth}%`,
          padding: plateInset,
          borderRadius: plateInset > 0 ? Math.round(plateInset * 0.6) : 0,
          background: theme.plate > 0 ? `rgba(0,0,0,${theme.plate})` : undefined,
        }}
      >
        <div
          ref={textRef}
          className="w-full"
          style={{
            fontWeight: theme.fontWeight,
            lineHeight: theme.lineHeight,
            textAlign: theme.textAlign,
            textTransform: theme.uppercase ? 'uppercase' : undefined,
            letterSpacing: theme.letterSpacing ? `${theme.letterSpacing}em` : undefined,
            ...textStroke(theme.textStroke),
            overflowWrap: 'break-word',
          }}
        >
          {lines.map((line, i) => (
            <div key={i} style={{ textWrap: prefixes ? 'pretty' : 'balance' }}>
              {prefixes?.[i] && (
                <sup
                  style={{
                    fontSize: '0.45em',
                    fontWeight: 500,
                    opacity: 0.75,
                    marginRight: '0.35em',
                    verticalAlign: 'top',
                    lineHeight: 1,
                  }}
                >
                  {prefixes[i]}
                </sup>
              )}
              {line}
            </div>
          ))}
        </div>
      </div>
      {footer && (
        <div
          className="absolute right-0 left-0"
          style={{
            bottom: footerSize > 22 ? 48 : 30,
            fontSize: footerSize,
            fontWeight: 500,
            opacity: footerSize > 22 ? 0.85 : 0.7,
            padding: `0 ${paddingX}px`,
            textAlign: footerSize > 22 ? theme.textAlign : 'center',
          }}
        >
          {footer}
        </div>
      )}
    </div>
  );
}

/** Обведення літер: чорний контур під заливкою (paint-order), щоб текст читався на світлому фоні. */
function textStroke(px: number): CSSProperties {
  if (px <= 0) return {};
  return {
    WebkitTextStroke: `${px}px rgba(0,0,0,.9)`,
    paintOrder: 'stroke fill',
  } as CSSProperties;
}

/** Зворотний відлік: великі цифри, що оновлюються щосекунди; після нуля — напис `finished`. */
function CountdownBlock({
  until,
  title,
  finished,
  theme,
  print,
}: {
  until: string;
  title: string;
  finished: string;
  theme: Theme;
  print: boolean;
}) {
  const target = new Date(until).getTime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (print) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [print]);
  const left = Math.max(0, Math.ceil((target - now) / 1000));
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  const shadow = theme.textShadow ? (print ? PRINT_SHADOW : SCREEN_SHADOW) : undefined;
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center text-center"
      style={{
        padding: `${theme.paddingY}px ${theme.paddingX}px`,
        gap: 36,
        color: theme.textColor,
        fontFamily: fontStack(theme.fontFamily),
        textShadow: shadow,
      }}
    >
      <div
        style={{
          fontSize: Math.round(theme.fontSize * 0.9),
          fontWeight: 500,
          opacity: 0.85,
          textTransform: theme.uppercase ? 'uppercase' : undefined,
        }}
      >
        {left > 0 ? title : ''}
      </div>
      <div
        style={{
          fontSize: left > 0 ? 300 : Math.min(200, theme.fontSize * 2.2),
          fontWeight: theme.fontWeight,
          lineHeight: 1,
          fontVariantNumeric: 'tabular-nums',
          letterSpacing: left > 0 ? '0.04em' : undefined,
          ...textStroke(theme.textStroke),
        }}
      >
        {left > 0 ? time : finished}
      </div>
    </div>
  );
}

const PROGRESS_INTERVAL_MS = 250;

/**
 * Відеоролик на екрані. Відтворенням керує пульт (стан playback): пауза, перемотування,
 * гучність, швидкість, повтор. Якщо браузер забороняє звук до першого кліку на сторінці —
 * відео грає без звуку, а пульт отримує про це позначку.
 */
function VideoSlide({
  url,
  posterUrl,
  mode,
  playback,
  onProgress,
}: {
  url: string;
  posterUrl: string | null;
  mode: SlideMode;
  playback: VideoPlayback;
  onProgress?: (progress: VideoProgress) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const soundBlocked = useRef(false);
  const lastSeq = useRef<number | null>(null);
  const live = mode === 'display';

  // Гучність, швидкість, повтор — застосовуються щоразу, коли змінюються.
  useEffect(() => {
    const video = ref.current;
    if (!video || !live) return;
    video.volume = playback.volume;
    video.playbackRate = playback.rate;
    video.loop = playback.loop;
    video.muted = playback.muted || soundBlocked.current;
  }, [live, playback.volume, playback.rate, playback.loop, playback.muted]);

  // Перемотування: лише коли пульт його попросив (seq змінився).
  useEffect(() => {
    const video = ref.current;
    if (!video || !live) return;
    if (lastSeq.current !== playback.seq && playback.seekTo !== null) {
      const target = playback.seekTo;
      const apply = () => {
        video.currentTime = Math.min(
          target,
          Number.isFinite(video.duration) ? video.duration : target,
        );
      };
      if (video.readyState >= 1) apply();
      else video.addEventListener('loadedmetadata', apply, { once: true });
    }
    lastSeq.current = playback.seq;
  }, [live, playback.seq, playback.seekTo]);

  // Пуск / пауза.
  useEffect(() => {
    const video = ref.current;
    if (!video || !live) return;
    if (!playback.playing) {
      video.pause();
      return;
    }
    video.play().catch(() => {
      // Автовідтворення зі звуком заборонене — граємо без звуку.
      soundBlocked.current = true;
      video.muted = true;
      void video.play().catch(() => undefined);
    });
  }, [live, playback.playing, playback.seq, url]);

  // Хід відтворення → пульт.
  useEffect(() => {
    const video = ref.current;
    if (!video || !live || !onProgress) return;
    const report = () =>
      onProgress({
        time: video.currentTime || 0,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        paused: video.paused,
        soundBlocked: soundBlocked.current,
      });
    const timer = setInterval(report, PROGRESS_INTERVAL_MS);
    const events = ['play', 'pause', 'seeked', 'loadedmetadata', 'ended'] as const;
    for (const name of events) video.addEventListener(name, report);
    // Після першого кліку по екрану браузер дозволяє звук — вмикаємо його.
    const unblock = () => {
      if (!soundBlocked.current) return;
      soundBlocked.current = false;
      video.muted = playback.muted;
      report();
    };
    window.addEventListener('pointerdown', unblock);
    window.addEventListener('keydown', unblock);
    return () => {
      clearInterval(timer);
      for (const name of events) video.removeEventListener(name, report);
      window.removeEventListener('pointerdown', unblock);
      window.removeEventListener('keydown', unblock);
    };
  }, [live, onProgress, playback.muted, url]);

  if (!live) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-black">
        {posterUrl && (
          <img src={posterUrl} alt="" className="absolute inset-0 size-full object-contain" />
        )}
        <div className="relative flex size-40 items-center justify-center rounded-full bg-black/60 text-white">
          <svg viewBox="0 0 24 24" className="size-20 translate-x-1 fill-current" aria-hidden>
            <path d="M8 5v14l11-7z" />
          </svg>
        </div>
      </div>
    );
  }
  return (
    <video
      ref={ref}
      src={url}
      poster={posterUrl ?? undefined}
      playsInline
      className="absolute inset-0 size-full bg-black object-contain"
    />
  );
}

/** Стартовий (титульний) слайд: логотип, назва служіння, підзаголовок. */
function TitleBlock({
  title,
  subtitle,
  logoUrl,
  theme,
  print,
}: {
  title: string;
  subtitle: string | null;
  logoUrl: string | null;
  theme: Theme;
  print: boolean;
}) {
  const shadow = theme.textShadow ? (print ? PRINT_SHADOW : SCREEN_SHADOW) : undefined;
  // Довга назва не має вилазити за слайд: розмір зменшується разом із довжиною.
  const titleSize = Math.round(
    Math.max(
      MIN_FONT_SIZE * 1.4,
      Math.min(theme.fontSize * 1.5, 132) * Math.min(1, 34 / Math.max(title.length, 1) + 0.35),
    ),
  );
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center text-center"
      style={{
        padding: `${theme.paddingY}px ${theme.paddingX}px`,
        gap: 44,
        color: theme.textColor,
        fontFamily: fontStack(theme.fontFamily),
        textShadow: shadow,
      }}
    >
      {logoUrl && (
        <img src={logoUrl} alt="" style={{ maxHeight: 300, maxWidth: 720, objectFit: 'contain' }} />
      )}
      <div
        style={{
          fontSize: titleSize,
          fontWeight: theme.fontWeight,
          lineHeight: 1.15,
          textTransform: theme.uppercase ? 'uppercase' : undefined,
          textWrap: 'balance',
          overflowWrap: 'break-word',
          maxWidth: '100%',
        }}
      >
        {title}
      </div>
      {subtitle && (
        <div
          style={{
            fontSize: Math.round(titleSize * 0.42),
            fontWeight: 500,
            opacity: 0.8,
            letterSpacing: '0.04em',
          }}
        >
          {subtitle}
        </div>
      )}
    </div>
  );
}

function slideKey(slide: LiveSlide | null): string {
  if (!slide) return 'none';
  switch (slide.kind) {
    case 'lyrics':
      return `l:${slide.sectionCode}:${slide.lines.join('|')}`;
    case 'text':
      return `t:${slide.lines.join('|')}`;
    case 'title':
      return `s:${slide.title}|${slide.subtitle ?? ''}|${slide.logoUrl ?? ''}`;
    case 'image':
      return `i:${slide.url}`;
    case 'countdown':
      return `c:${slide.until}|${slide.title}`;
    case 'scripture':
      return `b:${slide.reference}|${slide.verses.map((v) => v.n).join(',')}`;
    case 'video':
      return `v:${slide.youtubeId ?? slide.url}`;
    case 'blank':
      return 'blank';
  }
}

export function SlideRenderer({
  slide,
  theme,
  mode,
  liveMode = 'SLIDE',
  logoUrl,
  splashUrl,
  transparent,
  video,
  onVideoProgress,
  className,
}: Props) {
  const { ref, scale } = useScale(mode);
  const fontsVersion = useFontsVersion();
  // Перехід між слайдами — crossfade з теми; у мініатюрах і друці без анімації.
  const ms = mode === 'display' || mode === 'preview' ? theme.transitionMs : 0;

  const isPage =
    (slide?.kind === 'image' || slide?.kind === 'video') &&
    liveMode !== 'BLACK' &&
    liveMode !== 'LOGO' &&
    liveMode !== 'SPLASH';
  const backgroundId = [
    theme.bgColor,
    theme.bgMedia?.id ?? '-',
    theme.bgBlur,
    theme.bgOverlay,
    theme.bgFit,
  ].join(':');

  let content: ReactNode = null;
  let contentId = `${liveMode}:${slideKey(slide)}`;
  if (liveMode === 'BLACK') {
    content = <div className="absolute inset-0 bg-black" />;
    contentId = 'BLACK';
  } else if (liveMode === 'LOGO') {
    content = (
      <div className="absolute inset-0 flex items-center justify-center bg-black">
        {logoUrl && (
          <img
            src={logoUrl}
            alt=""
            className={cn(
              'object-contain',
              // картинка вступу замість логотипа — на весь екран
              logoUrl === splashUrl ? 'size-full' : 'max-h-[60%] max-w-[60%]',
            )}
          />
        )}
      </div>
    );
    contentId = 'LOGO';
  } else if (liveMode === 'SPLASH') {
    content = (
      <div className="absolute inset-0 bg-black">
        {splashUrl && <img src={splashUrl} alt="" className="size-full object-contain" />}
      </div>
    );
    contentId = 'SPLASH';
  } else if (slide?.kind === 'video' && slide.youtubeId) {
    content = (
      <YouTubeSlide
        youtubeId={slide.youtubeId}
        start={slide.start ?? 0}
        posterUrl={slide.posterUrl}
        live={mode === 'display'}
        playback={video ?? DEFAULT_VIDEO}
        onProgress={onVideoProgress}
      />
    );
  } else if (slide?.kind === 'video') {
    content = (
      <VideoSlide
        url={slide.url}
        posterUrl={slide.posterUrl}
        mode={mode}
        playback={video ?? DEFAULT_VIDEO}
        onProgress={onVideoProgress}
      />
    );
  } else if (slide?.kind === 'image') {
    content = (
      <img src={slide.url} alt="" className="absolute inset-0 size-full bg-black object-contain" />
    );
  } else if (liveMode === 'SLIDE' && slide?.kind === 'title') {
    content = (
      <TitleBlock
        title={slide.title}
        subtitle={slide.subtitle}
        logoUrl={slide.logoUrl}
        theme={theme}
        print={mode === 'print'}
      />
    );
  } else if (liveMode === 'SLIDE' && slide?.kind === 'scripture') {
    content = (
      <TextBlock
        lines={slide.verses.map((v) => v.text)}
        prefixes={slide.verses.length > 1 ? slide.verses.map((v) => String(v.n)) : undefined}
        footer={slide.reference}
        footerSize={34}
        theme={theme}
        fontsVersion={fontsVersion}
        print={mode === 'print'}
      />
    );
  } else if (liveMode === 'SLIDE' && slide?.kind === 'countdown') {
    content = (
      <CountdownBlock
        until={slide.until}
        title={slide.title}
        finished={slide.finished}
        theme={theme}
        print={mode === 'print' || mode === 'thumb'}
      />
    );
  } else if (liveMode === 'SLIDE' && (slide?.kind === 'lyrics' || slide?.kind === 'text')) {
    content = (
      <TextBlock
        lines={slide.lines}
        footer={slide.kind === 'lyrics' ? slide.footer : null}
        theme={theme}
        fontsVersion={fontsVersion}
        print={mode === 'print'}
      />
    );
  }

  // У друці полотно стоїть у куті без трансформацій: центрування відсотками зсуває
  // вміст під час розбиття на сторінки PDF.
  const canvasStyle: CSSProperties =
    mode === 'print'
      ? { position: 'absolute', top: 0, left: 0, width: SLIDE_WIDTH, height: SLIDE_HEIGHT }
      : {
          position: 'absolute',
          top: '50%',
          left: '50%',
          width: SLIDE_WIDTH,
          height: SLIDE_HEIGHT,
          transform: `translate(-50%, -50%) scale(${scale})`,
          visibility: scale === 0 ? 'hidden' : 'visible',
        };

  const canvas = (
    <div className="overflow-hidden" style={canvasStyle}>
      {!transparent && !isPage && (
        <Crossfade id={backgroundId} ms={ms}>
          <Background theme={theme} mode={mode} />
        </Crossfade>
      )}
      <Crossfade id={contentId} ms={ms}>
        {content}
      </Crossfade>
    </div>
  );

  if (mode === 'print') {
    return (
      <div
        className={cn('relative overflow-hidden', className)}
        style={{ width: SLIDE_WIDTH, height: SLIDE_HEIGHT }}
      >
        {canvas}
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className={cn(
        'relative overflow-hidden',
        mode === 'display' ? 'size-full' : 'aspect-video w-full',
        !transparent && 'bg-black',
        className,
      )}
    >
      {canvas}
    </div>
  );
}
