'use client';

/**
 * ПУЛЬТ (розділ 11.3): сетліст | слайди поточної пісні | «Зараз» і «Далі»,
 * унизу — режими екрана, тема, індикатор екрана і QR.
 * Показ слайда = один клік, без підтверджень. Темна тема, великі цілі для кліку.
 */
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Play,
  BookOpen,
  CircleDot,
  Eraser,
  Film,
  Keyboard,
  Megaphone,
  Monitor,
  MonitorPlay,
  Headphones,
  Heading,
  Image as ImageIcon,
  Music,
  Presentation,
  QrCode,
  Search,
  Square,
  Timer,
  WifiOff,
  Pencil,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { currentSlide, resolveTheme, type LiveItem, type LiveMode } from '@ws/shared';
import { AudioBar, togglePatch } from '@/components/control/AudioBar';
import { Hotkeys } from '@/components/control/Hotkeys';
import { LivePreview } from '@/components/control/LivePreview';
import { QuickFix } from '@/components/control/QuickFix';
import { RemoteQr } from '@/components/control/RemoteQr';
import { SlideGrid } from '@/components/control/SlideGrid';
import { SongSearch } from '@/components/control/SongSearch';
import { seekBy, VideoControls } from '@/components/control/VideoControls';
import { Button, Dialog, ErrorNote, PageLoading, Select } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { TeamZ } from '@ws/shared';
import { canEdit, useRequireAuth } from '@/lib/auth';
import { keys } from '@/lib/queries';
import { findSectionSlide, keyToCommand, type Command, type KeyInfo } from '@/lib/control-keys';
import { ChordsPasteDialog } from '@/components/setlist/ChordsPasteDialog';
import { ScreensDialog } from '@/components/control/ScreensDialog';
import {
  detectScreens,
  openDisplayWindow,
  openStageWindow,
  type ScreenChoice,
} from '@/lib/display-window';
import { useLiveRoom } from '@/lib/live';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const navAction =
  'flex h-7 items-center gap-1 rounded-md border border-line bg-bg px-2 text-xs text-ink-soft hover:border-line-strong hover:text-ink disabled:opacity-35';

const ITEM_ICON = {
  SONG: Music,
  TEXT: Megaphone,
  PRESENTATION: Presentation,
  VIDEO: Film,
  COUNTDOWN: Timer,
  SCRIPTURE: BookOpen,
  BLANK: Square,
  AUDIO: Headphones,
  HEADER: Heading,
  IMAGE: ImageIcon,
} as const;

const SHORTCUTS: Array<[string, string]> = [
  ['→  Пробіл  PageDown', 'наступний слайд (клікер)'],
  ['←  PageUp', 'попередній слайд'],
  ['↓ / ↑', 'наступна / попередня пісня'],
  ['B', 'чорний екран'],
  ['L', 'логотип'],
  ['I', 'заставка (картинка вступу)'],
  ['X', 'прибрати текст, лишити фон'],
  ['C', 'перейти до приспіву'],
  ['1 … 9', 'перейти до куплета N'],
  ['Esc', 'повернутися до показу слайда'],
  ['K', 'відео: пуск / пауза'],
  ['[  ]', 'відео: назад / вперед на 10 с'],
  ['M', 'відео: без звуку'],
  ['P', 'музика: пуск / пауза'],
  ['S', 'музика: плавно вимкнути'],
  ['Ctrl + K', 'швидкий пошук пісні'],
  ['+ / −', 'розмір тексту на екрані ±10 %'],
  ['0', 'розмір тексту як у темі'],
];

function ModeButton({
  mode,
  active,
  label,
  hint,
  icon: Icon,
  onClick,
}: {
  mode: LiveMode;
  active: boolean;
  label: string;
  hint: string;
  icon: typeof Square;
  onClick: (mode: LiveMode) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onClick(mode)}
      aria-pressed={active}
      title={`${label} (${hint})`}
      className={cn(
        'flex h-12 items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors',
        active
          ? 'border-warn bg-warn/20 text-warn'
          : 'border-line bg-raised text-ink-soft hover:border-line-strong hover:text-ink',
      )}
    >
      <Icon className="size-4" aria-hidden />
      <span className="hidden sm:inline">{label}</span>
      <kbd className="rounded bg-bg px-1.5 py-0.5 font-mono text-xs text-ink-mute">{hint}</kbd>
    </button>
  );
}

function Control() {
  const { setlistId } = useParams<{ setlistId: string }>();
  const { me, loading, error: authError } = useRequireAuth();
  const roomCode = me?.team.roomCode ?? null;
  // ?start=1 ставлять кнопки «Почати показ»: показ починається зі стартового слайда.
  // Значення фіксуємо один раз, а параметр прибираємо з адреси, щоб перезавантаження
  // сторінки посеред служіння не повертало екран на початок.
  const router = useRouter();
  const search = useSearchParams();
  const [restart] = useState(() => search.get('start') === '1');
  useEffect(() => {
    if (search.get('start')) router.replace(`/control/${setlistId}`);
  }, [router, search, setlistId]);
  // Клавіші клікера, натиснуті у вікні екрана (воно має фокус після відкриття показу).
  const commandRef = useRef<(command: Command) => void>(() => undefined);
  const onDisplayKey = useCallback((key: KeyInfo) => {
    const command = keyToCommand(key);
    if (command) commandRef.current(command);
  }, []);
  const live = useLiveRoom(roomCode, 'control', { setlistId, restart, onKey: onDisplayKey });
  const { state, deck, dispatch } = live;

  const [viewItemId, setViewItemId] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [fixOpen, setFixOpen] = useState(false);
  const [screensOpen, setScreensOpen] = useState(false);
  const [chordsOpen, setChordsOpen] = useState(false);
  const queryClient = useQueryClient();
  /** Акорди на екрані співаків: увімкнути чи сховати для всіх пісень одразу. */
  async function toggleStageChords() {
    if (!me) return;
    try {
      const saved = await api.patch(
        '/team',
        { stage: { ...me.team.stage, showChords: !me.team.stage.showChords } },
        TeamZ,
      );
      queryClient.setQueryData(keys.me, { ...me, team: saved });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }
  // Акорди під слайдами на пульті: щоб перевіряти їх під час підготовки.
  const [showChords, setShowChords] = useState(true);
  useEffect(() => {
    try {
      setShowChords(localStorage.getItem('ws:control:chords') !== '0');
    } catch {
      // сховище недоступне
    }
  }, []);
  const toggleChords = () =>
    setShowChords((on) => {
      try {
        localStorage.setItem('ws:control:chords', on ? '0' : '1');
      } catch {
        // сховище недоступне
      }
      return !on;
    });
  // Монітор, призначений співакам: якщо екран для них ще не відкрито, пропонуємо одну кнопку.
  const [stageScreen, setStageScreen] = useState<ScreenChoice | null>(null);
  useEffect(() => {
    if (screensOpen) return; // після закриття налаштувань перечитуємо вибір
    void detectScreens().then(({ choices }) =>
      setStageScreen(choices.find((c) => c.role === 'stage') ?? null),
    );
  }, [screensOpen]);
  // Де був показ перед швидким виправленням тексту — щоб повернутись на ту саму секцію.
  const keepRef = useRef<{ itemId: string; sectionCode: string; offset: number } | null>(null);

  // Центральна колонка слідує за ефіром, доки оператор не відкрив іншу пісню.
  useEffect(() => {
    setViewItemId(state.itemId);
  }, [state.itemId]);

  const current = currentSlide(state, deck);
  const viewItem: LiveItem | null =
    deck?.items.find((i) => i.id === viewItemId) ?? current?.item ?? deck?.items[0] ?? null;

  const toggleMode = useCallback(
    (mode: LiveMode) => dispatch({ type: 'mode', mode: state.mode === mode ? 'SLIDE' : mode }),
    [dispatch, state.mode],
  );

  const onCommand = useCallback(
    (command: Command) => {
      switch (command.type) {
        case 'next':
        case 'prev':
        case 'nextItem':
        case 'prevItem':
          return dispatch({ type: command.type });
        case 'toggle':
          return toggleMode(command.mode);
        case 'escape':
          return dispatch({ type: 'mode', mode: 'SLIDE' });
        case 'search':
          return setSearchOpen(true);
        case 'videoToggle':
          return dispatch({ type: 'video', patch: { playing: !state.video.playing } });
        case 'videoMute':
          return dispatch({ type: 'video', patch: { muted: !state.video.muted } });
        case 'audioToggle': {
          const patch = togglePatch(deck, state.audio, live.audioProgress, state.itemId);
          return patch ? dispatch({ type: 'audio', patch }) : undefined;
        }
        case 'audioStop':
          return dispatch({ type: 'audio', patch: { itemId: null } });
        case 'zoom':
          return dispatch({
            type: 'textScale',
            value: command.delta === 0 ? 1 : state.textScale + command.delta,
          });
        case 'videoSeek':
          return dispatch({
            type: 'video',
            patch: { seekTo: seekBy(live.videoProgress, command.delta) },
          });
        case 'chorus':
        case 'verse': {
          if (!current) return;
          const index = findSectionSlide(
            current.item,
            state.slideIndex,
            command.type === 'chorus' ? { kind: 'chorus' } : { kind: 'verse', n: command.n },
          );
          if (index !== null)
            dispatch({ type: 'goto', itemId: current.item.id, slideIndex: index });
        }
      }
    },
    [
      current,
      deck,
      dispatch,
      live.audioProgress,
      state.audio,
      state.itemId,
      live.videoProgress,
      state.slideIndex,
      state.textScale,
      state.video,
      toggleMode,
    ],
  );
  const dialogOpen = qrOpen || searchOpen || helpOpen || fixOpen || screensOpen || chordsOpen;
  commandRef.current = dialogOpen ? () => undefined : onCommand;

  /** Перед збереженням виправленого тексту: запам'ятати секцію та зсув у ній. */
  const rememberPosition = useCallback(() => {
    if (!current || current.slide.kind !== 'lyrics') return;
    const code = current.slide.sectionCode;
    let offset = 0;
    for (let i = state.slideIndex - 1; i >= 0; i--) {
      const slide = current.item.slides[i];
      if (slide?.kind !== 'lyrics' || slide.sectionCode !== code) break;
      offset++;
    }
    keepRef.current = { itemId: current.item.id, sectionCode: code, offset };
  }, [current, state.slideIndex]);

  // Дека перебудована після виправлення: повертаємось на ту саму секцію (рядки могли зсунутись).
  useEffect(() => {
    const keep = keepRef.current;
    if (!keep || !deck) return;
    const item = deck.items.find((i) => i.id === keep.itemId);
    if (!item || state.itemId !== keep.itemId) return;
    keepRef.current = null;
    const first = item.slides.findIndex(
      (s) => s.kind === 'lyrics' && s.sectionCode === keep.sectionCode,
    );
    if (first === -1) return;
    let last = first;
    while (
      item.slides[last + 1]?.kind === 'lyrics' &&
      (item.slides[last + 1] as { sectionCode: string }).sectionCode === keep.sectionCode
    ) {
      last++;
    }
    dispatch({ type: 'goto', itemId: item.id, slideIndex: Math.min(first + keep.offset, last) });
  }, [deck, dispatch, state.itemId]);

  async function saveScaleToTheme() {
    const theme = resolveTheme(deck, { themeId: state.themeId }, current?.item ?? null);
    if (!deck?.themes[theme.id]) return toast.error('Тему не знайдено');
    const fontSize = Math.min(200, Math.max(24, Math.round(theme.fontSize * state.textScale)));
    try {
      await api.patch(`/themes/${theme.id}`, { fontSize });
      dispatch({ type: 'textScale', value: 1 });
      toast.success(`Розмір ${fontSize}px збережено в тему «${theme.name}»`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (authError)
    return (
      <div className="p-6">
        <ErrorNote>{authError}</ErrorNote>
      </div>
    );
  if (loading || !me) return <PageLoading />;

  const themes = deck ? Object.values(deck.themes) : [];
  // Пункти програми, які можна переставляти (вступ — не пункт програми).
  const movable = (deck?.items ?? []).filter((i) => !i.id.startsWith('start:'));
  /** Поставити пункт одразу після afterId (null — на початок). Показ при цьому не збивається. */
  async function moveItem(itemId: string, afterId: string | null) {
    try {
      await api.post(`/setlists/${setlistId}/move`, { itemId, afterId });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex h-dvh flex-col bg-bg">
      <Hotkeys onCommand={onCommand} enabled={!dialogOpen} />

      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-3">
        <Link
          href={`/setlists/${setlistId}`}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-ink-mute hover:bg-raised hover:text-ink"
        >
          <ArrowLeft className="size-4" /> <span className="hidden sm:inline">Сетліст</span>
        </Link>
        <h1 className="min-w-0 flex-1 truncate font-semibold">{deck?.name ?? 'Пульт'}</h1>
        {!live.connected && (
          <span
            className="flex items-center gap-1.5 rounded-md bg-warn/15 px-2 py-1 text-xs text-warn"
            role="status"
          >
            <WifiOff className="size-3.5" aria-hidden />
            <span className="hidden md:inline">
              Немає зв’язку із сервером — керування екраном на цьому комп’ютері працює
            </span>
            <span className="md:hidden">Офлайн</span>
          </span>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSearchOpen(true)}
          title="Пошук пісні (Ctrl+K)"
        >
          <Search className="size-4" /> <span className="hidden lg:inline">Пошук</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setHelpOpen(true)} title="Гарячі клавіші">
          <Keyboard className="size-4" />
        </Button>
        {canEdit(me.role) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setFixOpen(true)}
            disabled={!viewItem?.songId}
            title="Виправити слова пісні — показ триває"
          >
            <Pencil className="size-4" /> <span className="hidden lg:inline">Виправити текст</span>
          </Button>
        )}
        {canEdit(me.role) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setChordsOpen(true)}
            disabled={!viewItem?.songId}
            title="Додати або виправити акорди цієї пісні — показ триває"
          >
            <Music className="size-4" /> <span className="hidden lg:inline">Акорди</span>
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={toggleChords}
          aria-pressed={showChords}
          className={showChords ? 'text-accent' : undefined}
          title="Показувати акорди під слайдами на пульті"
        >
          <span className="font-mono text-xs font-semibold">Am</span>
          <span className="hidden xl:inline">{showChords ? 'видно' : 'сховано'}</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setScreensOpen(true)}
          title="Екрани: для всіх і для співаків"
        >
          <Monitor className="size-4" /> <span className="hidden lg:inline">Екрани</span>
        </Button>
        <Button variant="primary" size="sm" onClick={() => roomCode && openDisplayWindow(roomCode)}>
          <MonitorPlay className="size-4" /> Відкрити екран
        </Button>
      </header>

      {stageScreen && !live.stageOnline && roomCode && (
        <div
          role="note"
          className="flex flex-wrap items-center gap-3 border-b border-accent/30 bg-accent/10 px-4 py-2 text-sm"
        >
          <span className="flex-1">
            Другий монітор призначено співакам ({stageScreen.label}), але екран для них ще не
            відкрито.
          </span>
          <Button
            size="sm"
            variant="primary"
            onClick={() => openStageWindow(roomCode, stageScreen.screen)}
          >
            Відкрити екран для співаків
          </Button>
        </div>
      )}

      {live.error && (
        <div className="p-3">
          <ErrorNote>{live.error}</ErrorNote>
        </div>
      )}

      {!deck ? (
        <div className="flex flex-1 items-center justify-center">
          {live.error ? null : <PageLoading />}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[16rem_minmax(0,1fr)_20rem]">
          <nav className="overflow-y-auto border-r border-line p-2" aria-label="Сетліст">
            {deck.items.length === 0 && (
              <p className="p-3 text-sm text-ink-mute">Сетліст порожній.</p>
            )}
            {deck.items.map((item, index) => {
              const Icon = ITEM_ICON[item.type];
              if (item.type === 'HEADER')
                return (
                  <div
                    key={item.id}
                    className="mt-3 mb-1 border-b border-line px-2 pb-1 text-xs font-semibold tracking-wide text-accent uppercase"
                  >
                    {item.title}
                  </div>
                );
              const live_ = item.id === state.itemId;
              const viewed = item.id === viewItem?.id;
              const at = movable.findIndex((i) => i.id === item.id);
              const liveAt = movable.findIndex((i) => i.id === state.itemId);
              return (
                <div
                  key={item.id}
                  className={cn('mb-1 rounded-lg', viewed ? 'bg-raised' : 'hover:bg-surface')}
                >
                  <button
                    type="button"
                    onClick={() => setViewItemId(item.id)}
                    onDoubleClick={() => dispatch({ type: 'goto', itemId: item.id, slideIndex: 0 })}
                    aria-current={viewed ? 'true' : undefined}
                    title="Клік — переглянути слайди; подвійний клік — одразу на екран"
                    className="flex w-full items-start gap-2 px-2.5 py-2.5 text-left"
                  >
                    <span className="mt-0.5 w-4 shrink-0 text-right text-xs text-ink-mute tabular-nums">
                      {item.id.startsWith('start:')
                        ? ''
                        : deck.items
                            .slice(0, index + 1)
                            .filter((i) => i.type !== 'HEADER' && !i.id.startsWith('start:'))
                            .length}
                    </span>
                    <Icon className="mt-0.5 size-4 shrink-0 text-ink-mute" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          'block truncate text-sm',
                          viewed ? 'font-semibold text-ink' : 'text-ink-soft',
                        )}
                      >
                        {item.title}
                      </span>
                      {item.subtitle && (
                        <span className="block truncate text-xs text-ink-mute">
                          {item.subtitle}
                        </span>
                      )}
                    </span>
                    {item.audio && (
                      <Headphones
                        className={cn(
                          'mt-1 size-3.5 shrink-0',
                          state.audio.itemId === item.id && state.audio.playing
                            ? 'text-accent'
                            : 'text-ink-mute',
                        )}
                        aria-label="З музикою"
                      />
                    )}
                    {live_ && (
                      <span
                        className="mt-1.5 size-2 shrink-0 rounded-full bg-live"
                        aria-label="В ефірі"
                      />
                    )}
                  </button>
                  {viewed && item.slides.length > 0 && (
                    <div
                      className="flex flex-wrap items-center gap-1 px-2 pb-2"
                      role="group"
                      aria-label={`Дії: ${item.title}`}
                    >
                      <button
                        type="button"
                        className={cn(navAction, 'border-accent text-accent')}
                        disabled={live_}
                        onClick={() => dispatch({ type: 'goto', itemId: item.id, slideIndex: 0 })}
                        title="Показати на екрані зараз"
                      >
                        <Play className="size-3.5" aria-hidden /> Зараз
                      </button>
                      {canEdit(me.role) && at !== -1 && (
                        <>
                          <button
                            type="button"
                            className={navAction}
                            disabled={live_ || liveAt === -1 || at === liveAt + 1}
                            onClick={() => void moveItem(item.id, movable[liveAt]?.id ?? null)}
                            title="Поставити одразу після того, що зараз на екрані"
                          >
                            Наступним
                          </button>
                          <button
                            type="button"
                            className={navAction}
                            disabled={at === 0}
                            onClick={() => void moveItem(item.id, movable[at - 2]?.id ?? null)}
                            aria-label={`Пересунути «${item.title}» вище`}
                            title="Вище"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            className={navAction}
                            disabled={at === movable.length - 1}
                            onClick={() => void moveItem(item.id, movable[at + 1]?.id ?? null)}
                            aria-label={`Пересунути «${item.title}» нижче`}
                            title="Нижче"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <main className="flex min-h-0 min-w-0 flex-col" aria-label="Слайди">
            {current?.slide.kind === 'video' && (
              <VideoControls
                name={current.slide.name}
                playback={state.video}
                progress={live.videoProgress}
                onChange={(patch) => dispatch({ type: 'video', patch })}
              />
            )}
            <div className="min-h-0 flex-1">
              {viewItem ? (
                <SlideGrid
                  key={viewItem.id}
                  item={viewItem}
                  theme={resolveTheme(deck, state, viewItem)}
                  liveIndex={viewItem.id === state.itemId ? state.slideIndex : null}
                  showChords={showChords}
                  onShow={(slideIndex) =>
                    dispatch({ type: 'goto', itemId: viewItem.id, slideIndex })
                  }
                />
              ) : (
                <p className="p-6 text-center text-ink-mute">
                  Додайте пісні в{' '}
                  <Link href={`/setlists/${setlistId}`} className="text-accent hover:underline">
                    сетліст
                  </Link>
                  .
                </p>
              )}
            </div>
          </main>

          <aside className="hidden overflow-y-auto border-l border-line lg:block">
            <LivePreview state={state} deck={deck} />
          </aside>
        </div>
      )}

      {deck && (
        <AudioBar
          deck={deck}
          playback={state.audio}
          progress={live.audioProgress}
          displayOnline={live.displayOnline}
          currentItemId={state.itemId}
          onChange={(patch) => dispatch({ type: 'audio', patch })}
        />
      )}

      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line bg-surface px-3 py-2">
        <ModeButton
          mode="BLACK"
          active={state.mode === 'BLACK'}
          label="Чорний"
          hint="B"
          icon={Square}
          onClick={toggleMode}
        />
        <ModeButton
          mode="LOGO"
          active={state.mode === 'LOGO'}
          label="Лого"
          hint="L"
          icon={CircleDot}
          onClick={toggleMode}
        />
        {deck?.splashUrl && (
          <ModeButton
            mode="SPLASH"
            active={state.mode === 'SPLASH'}
            label="Заставка"
            hint="I"
            icon={ImageIcon}
            onClick={toggleMode}
          />
        )}
        <ModeButton
          mode="CLEAR_TEXT"
          active={state.mode === 'CLEAR_TEXT'}
          label="Без тексту"
          hint="X"
          icon={Eraser}
          onClick={toggleMode}
        />

        {canEdit(me.role) && (
          <button
            type="button"
            onClick={() => void toggleStageChords()}
            aria-pressed={me.team.stage.showChords}
            title="Показувати чи ховати акорди на екрані для співаків"
            className={cn(
              'flex h-12 items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors',
              me.team.stage.showChords
                ? 'border-accent bg-accent/15 text-accent'
                : 'border-line bg-raised text-ink-soft hover:border-line-strong hover:text-ink',
            )}
          >
            <span className="font-mono text-xs font-semibold">Am</span>
            <span className="hidden sm:inline">
              Акорди співакам: {me.team.stage.showChords ? 'видно' : 'сховано'}
            </span>
          </button>
        )}

        <label className="ml-2 flex items-center gap-2 text-sm text-ink-mute">
          <span className="hidden md:inline">Тема:</span>
          <Select
            value={state.themeId ?? ''}
            onChange={(e) => dispatch({ type: 'theme', themeId: e.target.value || null })}
            className="h-10 w-44"
            aria-label="Тема для всього показу"
          >
            <option value="">Як у сетлісті</option>
            {themes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </label>

        <div className="ml-2 flex items-center gap-1" role="group" aria-label="Розмір тексту">
          <Button
            size="sm"
            onClick={() => onCommand({ type: 'zoom', delta: -0.1 })}
            title="Менший текст (−)"
            aria-label="Менший текст"
          >
            A−
          </Button>
          <button
            type="button"
            onClick={() => onCommand({ type: 'zoom', delta: 0 })}
            className="w-14 text-center text-sm text-ink-mute tabular-nums hover:text-ink"
            title="Скинути до розміру теми (0)"
            aria-label={`Розмір тексту ${Math.round(state.textScale * 100)}%`}
          >
            {Math.round(state.textScale * 100)}%
          </button>
          <Button
            size="sm"
            onClick={() => onCommand({ type: 'zoom', delta: 0.1 })}
            title="Більший текст (+)"
            aria-label="Більший текст"
          >
            A+
          </Button>
          {state.textScale !== 1 && canEdit(me.role) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={saveScaleToTheme}
              title="Зробити цей розмір постійним для теми"
            >
              Зберегти в тему
            </Button>
          )}
        </div>

        <div className="flex-1" />

        <span
          className={cn(
            'flex items-center gap-2 text-sm',
            live.displayOnline ? 'text-ok' : 'text-ink-mute',
          )}
          role="status"
        >
          <span
            className={cn('size-2.5 rounded-full', live.displayOnline ? 'bg-ok' : 'bg-line-strong')}
            aria-hidden
          />
          {live.displayOnline ? 'Екран підключено' : 'Екран не підключено'}
        </span>
        {live.stageOnline && (
          <span className="flex items-center gap-2 text-sm text-ok" role="status">
            <span className="size-2.5 rounded-full bg-ok" aria-hidden />
            Співаки бачать
          </span>
        )}
        <Button onClick={() => setQrOpen(true)} title="Пульт з телефона">
          <QrCode className="size-4" /> QR
        </Button>
      </footer>

      <RemoteQr open={qrOpen} onOpenChange={setQrOpen} />
      {viewItem?.songId && (
        <ChordsPasteDialog
          open={chordsOpen}
          onOpenChange={setChordsOpen}
          songId={viewItem.songId}
          songTitle={viewItem.title}
          onSaved={() => undefined}
        />
      )}
      <ScreensDialog open={screensOpen} onOpenChange={setScreensOpen} />
      <QuickFix
        item={viewItem}
        open={fixOpen}
        onOpenChange={setFixOpen}
        onBeforeSave={rememberPosition}
      />
      {deck && (
        <SongSearch
          open={searchOpen}
          onOpenChange={setSearchOpen}
          deck={deck}
          canAdd={canEdit(me.role)}
          onSelect={setViewItemId}
        />
      )}
      <Dialog open={helpOpen} onOpenChange={setHelpOpen} title="Гарячі клавіші">
        <dl className="space-y-2 text-sm">
          {SHORTCUTS.map(([keys, action]) => (
            <div key={keys} className="flex items-center justify-between gap-4">
              <dt className="font-mono text-ink">{keys}</dt>
              <dd className="text-right text-ink-mute">{action}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-ink-mute">
          Літерні клавіші працюють у будь-якій розкладці.
        </p>
      </Dialog>
    </div>
  );
}

export default function ControlPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Control />
    </Suspense>
  );
}
