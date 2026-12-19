'use client';

/**
 * Вступ програми: слайди на початку показу (титул, картинки чи QR, відлік, текст) і музика.
 * Слайди лежать стрічкою: їх можна перетягувати, пересувати стрілками, прибирати; вибраний слайд
 * редагується нижче. Вступ буває спільний для всіх програм або власний для однієї.
 */
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  GripVertical,
  ImagePlus,
  MonitorPlay,
  Timer,
  Trash2,
  Type,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  FALLBACK_THEME,
  SetlistZ,
  TeamZ,
  type IntroBlock,
  type LiveSlide,
  type SetlistIntro,
  type Team,
  type Theme,
} from '@ws/shared';
import { AudioCueEditor } from '@/components/audio/AudioCueEditor';
import { LogoPicker } from '@/components/media/LogoPicker';
import { MediaPicker } from '@/components/media/MediaPicker';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import { Button, Input, Select, Switch, Textarea } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { keys, useMe, useMedia, useSetlists } from '@/lib/queries';
import { draftKey } from '@/lib/setlist-editor';
import { toast } from '@/lib/toast';
import { cn, plural } from '@/lib/utils';
import { StartSlideCard } from './StartSlideCard';

type Props = {
  setlistId: string;
  setlistName: string;
  date: string;
  intro: SetlistIntro | null;
  onChange: (intro: SetlistIntro | null) => void;
  themes: Theme[];
  /** Назви пунктів програми — для «музика грає до». */
  itemTitles: string[];
};

const BLOCK_NAME: Record<IntroBlock['type'], string> = {
  title: 'Титул',
  image: 'Картинка',
  countdown: 'Відлік',
  text: 'Текст',
};

/** Спільний вступ у старому вигляді (титул + картинки) → слайди, які можна переставляти. */
export function introFromTeam(team: Team, setlistName: string): SetlistIntro {
  return {
    blocks: team.startSlide
      ? [
          {
            type: 'title',
            id: draftKey(),
            title: team.startSlideText ?? '',
            subtitle: team.startSlideText ? setlistName : '',
            showLogo: true,
            logoMediaId: null,
          },
          ...team.startSlideMedia.map((m): IntroBlock => ({
            type: 'image',
            id: draftKey(),
            mediaId: m.id,
          })),
        ]
      : [],
    audio: null,
  };
}

function SlideCard({
  block,
  index,
  count,
  slide,
  theme,
  selected,
  onSelect,
  onMove,
  onRemove,
  onDuplicate,
}: {
  block: IntroBlock;
  index: number;
  count: number;
  slide: LiveSlide;
  theme: Theme;
  selected: boolean;
  onSelect: () => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  onDuplicate: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
  });
  const n = index + 1;
  const tool = 'rounded p-1 text-ink-mute hover:bg-raised hover:text-ink disabled:opacity-30';
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'w-40 shrink-0 overflow-hidden rounded-lg border-2 bg-bg',
        selected ? 'border-accent' : 'border-line',
        isDragging && 'relative z-10 opacity-80 shadow-2xl',
      )}
      data-testid="intro-slide"
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Слайд вступу ${n}: ${BLOCK_NAME[block.type]}`}
        className="relative block w-full"
      >
        <SlideRenderer mode="thumb" slide={slide} theme={theme} />
        <span className="absolute top-1 left-1 rounded bg-black/70 px-1.5 text-xs font-semibold text-white">
          {n}
        </span>
      </button>
      <div className="flex items-center justify-between px-1 py-0.5">
        <button
          type="button"
          className={cn(tool, 'cursor-grab touch-none active:cursor-grabbing')}
          aria-label={`Перетягнути слайд вступу ${n}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" />
        </button>
        <button
          type="button"
          className={tool}
          disabled={index === 0}
          onClick={() => onMove(-1)}
          aria-label={`Слайд вступу ${n}: раніше`}
          title="Раніше"
        >
          <ChevronLeft className="size-4" />
        </button>
        <button
          type="button"
          className={tool}
          disabled={index === count - 1}
          onClick={() => onMove(1)}
          aria-label={`Слайд вступу ${n}: пізніше`}
          title="Пізніше"
        >
          <ChevronRight className="size-4" />
        </button>
        <button
          type="button"
          className={tool}
          onClick={onDuplicate}
          aria-label={`Слайд вступу ${n}: копія`}
          title="Зробити копію"
        >
          <Copy className="size-4" />
        </button>
        <button
          type="button"
          className={cn(tool, 'hover:text-danger')}
          onClick={onRemove}
          aria-label={`Прибрати слайд вступу ${n}`}
          title="Прибрати"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** Поля вибраного слайда. */
function BlockFields({
  block,
  slide,
  setlistName,
  mediaName,
  onChange,
}: {
  block: IntroBlock;
  slide: LiveSlide;
  setlistName: string;
  mediaName: string | null;
  onChange: (block: IntroBlock) => void;
}) {
  const [logoOpen, setLogoOpen] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  return (
    <div className="space-y-2">
      {block.type === 'title' && (
        <>
          <Input
            className="h-9"
            value={block.title}
            maxLength={200}
            placeholder={`${setlistName} (назва програми)`}
            onChange={(e) => onChange({ ...block, title: e.target.value })}
            aria-label="Заголовок вступу"
          />
          <Input
            className="h-9"
            value={block.subtitle}
            maxLength={200}
            placeholder="Підзаголовок (порожньо — назва церкви)"
            onChange={(e) => onChange({ ...block, subtitle: e.target.value })}
            aria-label="Підзаголовок вступу"
          />
          <Switch
            checked={block.showLogo}
            onChange={(showLogo) => onChange({ ...block, showLogo })}
            label="Показувати логотип"
          />
          {block.showLogo && (
            <div className="flex flex-wrap items-center gap-2">
              {slide.kind === 'title' && slide.logoUrl && (
                <img
                  src={slide.logoUrl}
                  alt="Логотип вступу"
                  className="h-9 max-w-24 rounded border border-line bg-black object-contain p-0.5"
                />
              )}
              <Button size="sm" onClick={() => setLogoOpen(true)}>
                <ImagePlus className="size-4" /> Вибрати логотип
              </Button>
              <span className="text-xs text-ink-mute">
                {block.logoMediaId ? 'свій для цього вступу' : 'звичайний'}
              </span>
            </div>
          )}
          <LogoPicker
            open={logoOpen}
            onOpenChange={setLogoOpen}
            selectedId={block.logoMediaId}
            clearLabel="Звичайний логотип"
            onPick={(m) => onChange({ ...block, logoMediaId: m?.id ?? null })}
          />
        </>
      )}
      {block.type === 'countdown' && (
        <>
          <Input
            className="h-9"
            value={block.title}
            maxLength={200}
            onChange={(e) => onChange({ ...block, title: e.target.value })}
            aria-label="Напис над відліком вступу"
          />
          <p className="text-xs text-ink-mute">Відлік іде до дати й часу програми.</p>
        </>
      )}
      {block.type === 'text' && (
        <Textarea
          rows={Math.max(3, block.text.split('\n').length)}
          value={block.text}
          maxLength={2000}
          placeholder="Текст. Порожній рядок розділяє слайди."
          onChange={(e) => onChange({ ...block, text: e.target.value })}
          aria-label="Текст вступу"
        />
      )}
      {block.type === 'image' && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm text-ink-soft">
            {mediaName ?? 'Картинку видалено з медіатеки'}
          </span>
          <Button size="sm" onClick={() => setImageOpen(true)}>
            <ImagePlus className="size-4" /> Замінити картинку
          </Button>
          <MediaPicker
            open={imageOpen}
            onOpenChange={setImageOpen}
            imagesOnly
            title="Картинка вступу"
            clearLabel="Скасувати"
            onPick={(m) => m && onChange({ ...block, mediaId: m.id })}
          />
        </div>
      )}
    </div>
  );
}

/** Стрічка слайдів вступу з редагуванням вибраного й музикою. */
function IntroBlocks({
  intro,
  onChange,
  slideFor,
  theme,
  setlistName,
  itemTitles,
}: {
  intro: SetlistIntro;
  onChange: (intro: SetlistIntro) => void;
  slideFor: (block: IntroBlock) => LiveSlide;
  theme: Theme;
  setlistName: string;
  itemTitles: string[];
}) {
  const media = useMedia();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const { blocks } = intro;
  const selected = blocks.find((b) => b.id === selectedId) ?? blocks[0] ?? null;
  const setBlocks = (next: IntroBlock[]) => onChange({ ...intro, blocks: next });
  const add = (block: IntroBlock, after = blocks.length - 1) => {
    setBlocks([...blocks.slice(0, after + 1), block, ...blocks.slice(after + 1)]);
    setSelectedId(block.id);
  };

  return (
    <div className="space-y-4">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (!over || active.id === over.id) return;
          const from = blocks.findIndex((b) => b.id === active.id);
          const to = blocks.findIndex((b) => b.id === over.id);
          if (from !== -1 && to !== -1) setBlocks(arrayMove(blocks, from, to));
        }}
      >
        <SortableContext items={blocks.map((b) => b.id)} strategy={rectSortingStrategy}>
          <div className="flex flex-wrap gap-2" role="list" aria-label="Слайди вступу">
            {blocks.map((block, i) => (
              <SlideCard
                key={block.id}
                block={block}
                index={i}
                count={blocks.length}
                slide={slideFor(block)}
                theme={theme}
                selected={block.id === selected?.id}
                onSelect={() => setSelectedId(block.id)}
                onMove={(delta) => setBlocks(arrayMove(blocks, i, i + delta))}
                onRemove={() => setBlocks(blocks.filter((b) => b.id !== block.id))}
                onDuplicate={() => add({ ...block, id: draftKey() }, i)}
              />
            ))}
            {blocks.length === 0 && (
              <p className="text-sm text-ink-mute">
                Вступу немає: показ почнеться з першого пункту програми. Додайте слайд нижче.
              </p>
            )}
          </div>
        </SortableContext>
      </DndContext>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-ink-mute">Додати слайд:</span>
        <Button
          size="sm"
          onClick={() =>
            add({
              type: 'title',
              id: draftKey(),
              title: '',
              subtitle: '',
              showLogo: true,
              logoMediaId: null,
            })
          }
        >
          <MonitorPlay className="size-4" /> Титул
        </Button>
        <Button size="sm" onClick={() => setPicker(true)}>
          <ImagePlus className="size-4" /> Картинка або QR
        </Button>
        <Button
          size="sm"
          onClick={() => add({ type: 'countdown', id: draftKey(), title: 'До початку служіння' })}
        >
          <Timer className="size-4" /> Відлік
        </Button>
        <Button size="sm" onClick={() => add({ type: 'text', id: draftKey(), text: '' })}>
          <Type className="size-4" /> Текст
        </Button>
      </div>

      {selected && (
        <div className="rounded-lg border border-line p-3" aria-label="Вибраний слайд" role="group">
          <div className="mb-2 text-sm font-medium text-ink-soft">
            Слайд {blocks.indexOf(selected) + 1}: {BLOCK_NAME[selected.type]}
          </div>
          <BlockFields
            key={selected.id}
            block={selected}
            slide={slideFor(selected)}
            setlistName={setlistName}
            mediaName={
              selected.type === 'image'
                ? (media.data?.find((m) => m.id === selected.mediaId)?.name ?? null)
                : null
            }
            onChange={(next) => setBlocks(blocks.map((b) => (b.id === selected.id ? next : b)))}
          />
        </div>
      )}

      <div>
        <span className="mb-1.5 block text-sm font-medium text-ink-soft">Музика вступу</span>
        <AudioCueEditor
          cue={intro.audio}
          onChange={(audio) => onChange({ ...intro, audio })}
          following={['Вступ', ...itemTitles]}
        />
      </div>
      <MediaPicker
        open={picker}
        onOpenChange={setPicker}
        imagesOnly
        title="Картинка вступу"
        clearLabel="Скасувати"
        onPick={(m) => m && add({ type: 'image', id: draftKey(), mediaId: m.id })}
      />
    </div>
  );
}

export function IntroEditor({
  setlistId,
  setlistName,
  date,
  intro,
  onChange,
  themes,
  itemTitles,
}: Props) {
  const { data: me } = useMe();
  const media = useMedia();
  const setlists = useSetlists();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  // Спільний вступ: правки видно одразу, а зберігаються через пів секунди після останньої.
  const [shared, setShared] = useState<SetlistIntro | null>(null);
  const sharedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverShared = me?.team.intro ?? null;
  useEffect(() => {
    if (!sharedTimer.current) setShared(serverShared);
  }, [serverShared]);
  useEffect(() => () => void (sharedTimer.current && clearTimeout(sharedTimer.current)), []);
  if (!me) return null;
  const { team } = me;
  const theme = themes.find((t) => t.id === team.defaultThemeId) ?? FALLBACK_THEME;

  const slideFor = (block: IntroBlock): LiveSlide => {
    switch (block.type) {
      case 'title':
        return {
          kind: 'title',
          title: block.title.trim() || setlistName,
          subtitle: block.subtitle.trim() || team.name,
          logoUrl: block.showLogo
            ? (media.data?.find((m) => m.id === block.logoMediaId)?.url ?? team.logoUrl)
            : null,
        };
      case 'countdown':
        return { kind: 'countdown', until: date, title: block.title, finished: 'Починаємо!' };
      case 'text':
        return { kind: 'text', lines: block.text.split(/\n\s*\n/)[0]!.split('\n') };
      case 'image':
        return { kind: 'image', url: media.data?.find((m) => m.id === block.mediaId)?.url ?? '' };
    }
  };

  function changeShared(next: SetlistIntro | null) {
    setShared(next);
    if (sharedTimer.current) clearTimeout(sharedTimer.current);
    sharedTimer.current = setTimeout(async () => {
      sharedTimer.current = null;
      try {
        const saved = await api.patch('/team', { intro: next }, TeamZ);
        queryClient.setQueryData(keys.me, { ...me!, team: saved });
      } catch (err) {
        toast.error(errorMessage(err));
      }
    }, 500);
  }

  async function copyFrom(id: string) {
    try {
      const source = await queryClient.fetchQuery({
        queryKey: ['setlist-intro', id],
        queryFn: () => api.get(`/setlists/${id}`, SetlistZ),
      });
      if (!source.intro) return toast.info('У тій програмі використано спільний вступ.');
      onChange(source.intro);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const others = (setlists.data ?? []).filter((s) => s.id !== setlistId);
  const shown = intro ?? shared;
  const summary = shown
    ? [
        shown.blocks.length > 0
          ? plural(shown.blocks.length, 'слайд', 'слайди', 'слайдів')
          : 'без слайдів',
        shown.audio && 'з музикою',
      ]
        .filter(Boolean)
        .join(', ')
    : team.startSlide
      ? [
          team.startSlideText || setlistName,
          team.startSlideMedia.length > 0 && `+ ${team.startSlideMedia.length} стат.`,
        ]
          .filter(Boolean)
          .join(' ')
      : 'вимкнено — показ почнеться з першого елемента';

  return (
    <div className="mb-2 rounded-xl border border-line bg-surface">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-3 text-left"
      >
        <MonitorPlay className="size-4 shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">
            Вступ{' '}
            {intro ? '(власний)' : shared ? '· спільний для всіх програм' : '· Стартовий слайд'}
          </span>
          <span className="block truncate text-xs text-ink-mute">{summary}</span>
        </span>
        <span className="text-xs text-accent">{open ? 'Згорнути' : 'Налаштувати'}</span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-line p-3">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Який вступ">
            <Button
              size="sm"
              role="radio"
              aria-checked={!intro}
              variant={intro ? 'secondary' : 'primary'}
              onClick={() => onChange(null)}
            >
              Спільний для всіх програм
            </Button>
            <Button
              size="sm"
              role="radio"
              aria-checked={Boolean(intro)}
              variant={intro ? 'primary' : 'secondary'}
              onClick={() => !intro && onChange(shared ?? introFromTeam(team, setlistName))}
            >
              Власний для цієї програми
            </Button>
            {others.length > 0 && (
              <Select
                className="h-8 w-56 text-xs"
                value=""
                onChange={(e) => e.target.value && void copyFrom(e.target.value)}
                aria-label="Взяти вступ з іншої програми"
              >
                <option value="">Взяти з іншої програми…</option>
                {others.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.isTemplate ? `Шаблон: ${s.name}` : s.name}
                  </option>
                ))}
              </Select>
            )}
          </div>

          {intro ? (
            <IntroBlocks
              intro={intro}
              onChange={onChange}
              slideFor={slideFor}
              theme={theme}
              setlistName={setlistName}
              itemTitles={itemTitles}
            />
          ) : shared ? (
            <>
              <p className="text-xs text-ink-mute">
                Ці слайди показуються на початку кожної програми, де немає власного вступу.
              </p>
              <IntroBlocks
                intro={shared}
                onChange={changeShared}
                slideFor={slideFor}
                theme={theme}
                setlistName={setlistName}
                itemTitles={itemTitles}
              />
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-sm">
                <span className="min-w-48 flex-1">
                  Хочете міняти порядок слайдів, додавати відлік чи текст? Перейдіть на новий вигляд
                  вступу — нинішні слайди збережуться.
                </span>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => changeShared(introFromTeam(team, setlistName))}
                >
                  Редагувати слайди вступу
                </Button>
              </div>
              <StartSlideCard setlistName={setlistName} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
