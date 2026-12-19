'use client';

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Headphones,
  Heading,
  Image as ImageIcon,
  Eye,
  EyeOff,
  Redo2,
  Undo2,
  Check,
  Copy,
  FileUp,
  Film,
  GripVertical,
  ListOrdered,
  Monitor,
  BookOpen,
  Megaphone,
  Palette,
  Music,
  Play,
  Plus,
  Presentation,
  Search,
  Square,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  FALLBACK_THEME,
  ImportJobZ,
  JobIdZ,
  PresentationZ,
  SetlistZ,
  SongZ,
  UPLOAD_RULES,
  defaultCue,
  transposeChord,
  TRANSPOSE_RANGE,
  usesGermanB,
  type Media,
  type SetlistIntro,
  type Setlist,
  type Theme,
} from '@ws/shared';
import { ExportButton } from '@/components/ExportButton';
import { ProjectorSetup } from '@/components/control/ProjectorSetup';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  ErrorNote,
  Input,
  PageLoading,
  Select,
  Switch,
  Spinner,
  Textarea,
} from '@/components/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { canEdit } from '@/lib/auth';
import { openDisplayWindow, warmDisplayRoute } from '@/lib/display-window';
import { keys, useMe, useSetlist, useSongs, useThemes } from '@/lib/queries';
import {
  applySaved,
  blankDraft,
  cloneDraft,
  draftTitle,
  insertAfter,
  parseDuration,
  restoreIds,
  schedule as planSchedule,
  effectiveOrder,
  songDraft,
  toDrafts,
  toInput,
  type DraftItem,
} from '@/lib/setlist-editor';
import { takePastedProgram } from '@/lib/program-text';
import { toast } from '@/lib/toast';
import { MediaPicker } from '@/components/media/MediaPicker';
import { QuickAddBar } from '@/components/setlist/QuickAddBar';
import { ItemStyleDialog } from '@/components/setlist/ItemStyleDialog';
import { ScriptureEditor } from '@/components/setlist/ScriptureEditor';
import { StageNotesEditor } from '@/components/setlist/StageNotesEditor';
import { ScreensDialog } from '@/components/control/ScreensDialog';
import { YoutubeLinkDialog } from '@/components/media/YoutubeLinkDialog';
import { youtubePoster } from '@/lib/youtube';
import { ChordsPasteDialog } from '@/components/setlist/ChordsPasteDialog';
import { IntroEditor } from '@/components/setlist/IntroEditor';
import { AudioCueEditor } from '@/components/audio/AudioCueEditor';
import { AudioPicker, isAudioFile } from '@/components/audio/AudioPicker';
import { formatTime } from '@/components/control/VideoControls';
import { useMediaUpload } from '@/components/media/MediaPicker';
import { uploadFile } from '@/lib/upload';
import { cn, plural, toLocalInput } from '@/lib/utils';

const SAVE_DELAY_MS = 700;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const TYPE_META = {
  SONG: { icon: Music, label: 'Пісня' },
  TEXT: { icon: Megaphone, label: 'Оголошення' },
  SCRIPTURE: { icon: BookOpen, label: 'Писання' },
  COUNTDOWN: { icon: Timer, label: 'Відлік' },
  PRESENTATION: { icon: Presentation, label: 'Презентація' },
  VIDEO: { icon: Film, label: 'Відео' },
  BLANK: { icon: Square, label: 'Фон без слів' },
  AUDIO: { icon: Headphones, label: 'Музика' },
  IMAGE: { icon: ImageIcon, label: 'Картинка' },
  HEADER: { icon: Heading, label: 'Розділ' },
} as const;

function OrderOverrideEditor({
  draft,
  onChange,
}: {
  draft: DraftItem;
  onChange: (order: string[]) => void;
}) {
  const order = effectiveOrder(draft);
  const custom = draft.orderOverride.length > 0;
  return (
    <div className="mt-3 rounded-lg border border-line bg-bg p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-ink-mute">
        <span>Порядок секцій для цього служіння</span>
        {custom && (
          <button
            type="button"
            className="text-accent hover:underline"
            onClick={() => onChange([])}
          >
            Як у пісні
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {order.map((code, i) => (
          <span
            key={`${code}-${i}`}
            className="inline-flex items-center rounded-md border border-line bg-raised text-xs"
          >
            <span className="py-1 pr-1 pl-2 font-mono font-semibold">{code}</span>
            <button
              type="button"
              className="rounded-r-md px-1 py-1 text-ink-mute hover:bg-line hover:text-ink"
              onClick={() => onChange(order.filter((_, index) => index !== i))}
              aria-label={`Прибрати ${code}`}
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-ink-mute">Додати:</span>
        {draft.song?.sections.map((section) => (
          <button
            key={section.code}
            type="button"
            title={section.label}
            onClick={() => onChange([...order, section.code])}
            className="rounded-md border border-dashed border-line px-2 py-0.5 font-mono text-xs text-ink-soft hover:border-line-strong hover:text-ink"
          >
            + {section.code}
          </button>
        ))}
      </div>
    </div>
  );
}

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });

function DurationInput({
  value,
  onChange,
  disabled,
  label,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  disabled?: boolean;
  label: string;
}) {
  const shown = value === null ? '' : formatTime(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return (
    <input
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const parsed = parseDuration(text);
        if (parsed === undefined) {
          setText(shown);
          toast.info('Тривалість: хвилини («5») або хвилини й секунди («5:30»).');
        } else {
          if (parsed !== value) onChange(parsed);
          setText(parsed === null ? '' : formatTime(parsed));
        }
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      placeholder="хв"
      title="Тривалість: 5 або 5:30"
      className="h-8 w-16 shrink-0 rounded-md border border-transparent bg-transparent text-center text-sm text-ink-mute tabular-nums hover:border-line focus:border-accent focus:outline-none"
      aria-label={label}
    />
  );
}

function ItemRow({
  draft,
  index,
  number,
  startsAt,
  following,
  open,
  onToggle,
  onDuplicate,
  onReplace,
  onBackgroundToAll,
  themes,
  defaultThemeId,
  editable,
  onChange,
  onRemove,
}: {
  draft: DraftItem;
  index: number;
  /** Номер пункту (розділи не рахуються). */
  number: number;
  startsAt: number | null;
  following: string[];
  open: boolean;
  onToggle: () => void;
  onDuplicate: () => void;
  onReplace: () => void;
  /** Поставити фон цього пункту всім пісням програми. */
  onBackgroundToAll: () => void;
  themes: Theme[];
  defaultThemeId: string | null;
  editable: boolean;
  onChange: (patch: Partial<DraftItem>) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: draft.key,
    disabled: !editable,
  });
  const [orderOpen, setOrderOpen] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [bgOpen, setBgOpen] = useState(false);
  const [chordsOpen, setChordsOpen] = useState(false);
  const baseTheme =
    themes.find((t) => t.id === draft.themeId) ??
    themes.find((t) => t.id === defaultThemeId) ??
    themes[0] ??
    FALLBACK_THEME;
  const meta = TYPE_META[draft.type];
  const Icon = meta.icon;

  // Пісня ще імпортується або шукається: рядок тримає своє місце в порядку.
  if (draft.pending) {
    const failed = Boolean(draft.pending.error);
    return (
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        className={cn(
          'flex items-center gap-3 rounded-xl border border-dashed p-3',
          failed ? 'border-danger/50 bg-danger/5' : 'border-line bg-surface',
        )}
      >
        <span className="w-5 shrink-0 text-right text-sm text-ink-mute tabular-nums">
          {index + 1}
        </span>
        {failed ? (
          <Music className="size-4 shrink-0 text-danger" aria-hidden />
        ) : (
          <Spinner className="size-4 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className={cn('truncate text-sm', failed ? 'text-ink' : 'text-ink-soft')}>
            {draft.pending.label}
          </div>
          {failed && <div className="text-xs text-danger">{draft.pending.error}</div>}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="size-8 shrink-0 px-0 hover:text-danger"
          onClick={onRemove}
          aria-label={`Прибрати рядок ${index + 1}`}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    );
  }

  const title = draftTitle(draft);
  const sampleLines =
    draft.type === 'SONG'
      ? [title, 'Рядок тексту пісні']
      : draft.type === 'TEXT'
        ? draft.text.split('\n').filter(Boolean).slice(0, 3)
        : [title];

  const grip = editable && (
    <button
      type="button"
      className="cursor-grab touch-none rounded p-1 text-ink-mute hover:bg-raised hover:text-ink active:cursor-grabbing"
      aria-label={`Перетягнути елемент ${index + 1}`}
      {...attributes}
      {...listeners}
    >
      <GripVertical className="size-4" />
    </button>
  );
  const actions = editable && (
    <div className="flex shrink-0">
      {draft.type !== 'HEADER' && (
        <Button
          variant="ghost"
          size="sm"
          className="size-8 px-0"
          onClick={() => onChange({ skipped: !draft.skipped })}
          aria-pressed={draft.skipped}
          title={draft.skipped ? 'Повернути в показ' : 'Пропустити (не показувати)'}
          aria-label={`Пропустити елемент ${index + 1}`}
        >
          {draft.skipped ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="size-8 px-0"
        onClick={onDuplicate}
        title="Зробити копію"
        aria-label={`Копіювати елемент ${index + 1}`}
      >
        <Copy className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="size-8 px-0 hover:text-danger"
        onClick={onRemove}
        aria-label={`Прибрати елемент ${index + 1}`}
      >
        <Trash2 className="size-4" />
      </Button>
    </div>
  );

  if (draft.type === 'HEADER') {
    return (
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        className={cn(
          'mt-3 flex items-center gap-2 border-b-2 border-accent/40 px-3 pb-1',
          isDragging && 'relative z-10 opacity-80',
        )}
      >
        {grip}
        <input
          value={draft.title}
          disabled={!editable}
          maxLength={200}
          onChange={(e) => onChange({ title: e.target.value })}
          placeholder="Назва розділу"
          className="h-8 min-w-0 flex-1 bg-transparent font-semibold text-accent focus:outline-none"
          aria-label="Назва розділу"
        />
        {actions}
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'rounded-xl border bg-surface',
        open ? 'border-line-strong' : 'border-line',
        isDragging && 'relative z-10 opacity-80 shadow-2xl',
      )}
    >
      <div className="flex items-center gap-2 px-3 py-1.5">
        {grip}
        <span className="w-5 shrink-0 text-right text-sm text-ink-mute tabular-nums">{number}</span>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
        >
          {open ? (
            <ChevronDown className="size-4 shrink-0 text-ink-mute" aria-hidden />
          ) : (
            <ChevronRight className="size-4 shrink-0 text-ink-mute" aria-hidden />
          )}
          <Icon className="size-4 shrink-0 text-ink-mute" aria-hidden />
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                'block truncate font-medium',
                draft.skipped && 'text-ink-mute line-through',
              )}
            >
              {title}
            </span>
            {draft.type === 'SONG' && draft.song && (
              <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-mute">
                {draft.song.author && <span>{draft.song.author}</span>}
                {draft.song.key && <Badge>{draft.song.key}</Badge>}
                <span className="font-mono">{effectiveOrder(draft).join(' ')}</span>
                {draft.orderOverride.length > 0 && <Badge tone="accent">свій порядок</Badge>}
              </span>
            )}
            {draft.type === 'PRESENTATION' && draft.presentation && (
              <span className="text-xs text-ink-mute">
                {plural(draft.presentation.pages.length, 'сторінка', 'сторінки', 'сторінок')}
              </span>
            )}
            {draft.type === 'COUNTDOWN' && draft.countdownTo && (
              <span className="text-xs text-ink-mute">
                до {clock(new Date(draft.countdownTo).getTime())}
              </span>
            )}
          </span>
          {draft.audio && draft.type !== 'AUDIO' && (
            <Badge tone="accent">
              <Headphones className="size-3" aria-hidden /> музика
            </Badge>
          )}
        </button>
        {draft.style && (
          <Badge tone="accent" className="hidden sm:inline-flex">
            стиль
          </Badge>
        )}
        {startsAt !== null && !draft.skipped && (
          <span
            className="hidden text-xs text-ink-mute tabular-nums sm:block"
            title="Початок за планом"
          >
            {clock(startsAt)}
          </span>
        )}
        <DurationInput
          value={draft.duration}
          onChange={(duration) => onChange({ duration })}
          disabled={!editable}
          label={`Тривалість елемента ${index + 1}`}
        />
        {actions}
      </div>

      {open && (
        <div className="space-y-3 border-t border-line p-3">
          {draft.type === 'SCRIPTURE' && (
            <ScriptureEditor
              value={draft.scripture}
              onChange={(scripture) => onChange({ scripture })}
              disabled={!editable}
            />
          )}
          {draft.type === 'COUNTDOWN' && (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={draft.title}
                onChange={(e) => onChange({ title: e.target.value })}
                placeholder="До початку служіння"
                className="h-9 min-w-48 flex-1"
                disabled={!editable}
                aria-label="Напис над відліком"
              />
              <Input
                type="datetime-local"
                value={draft.countdownTo ? toLocalInput(draft.countdownTo) : ''}
                onChange={(e) =>
                  onChange({
                    countdownTo: e.target.value ? new Date(e.target.value).toISOString() : null,
                  })
                }
                className="h-9 w-52"
                disabled={!editable}
                aria-label="Відлік до"
              />
            </div>
          )}
          {(draft.type === 'TEXT' ||
            draft.type === 'SONG' ||
            draft.type === 'BLANK' ||
            draft.type === 'VIDEO' ||
            draft.type === 'IMAGE' ||
            draft.type === 'PRESENTATION' ||
            draft.type === 'AUDIO') && (
            <div>
              <span className="mb-1 block text-xs text-ink-mute">
                Назва — бачиш лише ти на пульті
              </span>
              <Input
                value={draft.title}
                maxLength={200}
                onChange={(e) => onChange({ title: e.target.value })}
                placeholder={draft.song?.title ?? 'Назва в списку'}
                className="h-9"
                disabled={!editable}
                aria-label={draft.type === 'TEXT' ? 'Заголовок оголошення' : 'Назва пункту'}
              />
            </div>
          )}
          {draft.type === 'TEXT' && (
            <div>
              <span className="mb-1 block text-xs text-ink-mute">На екрані — бачать усі</span>
              <Textarea
                value={draft.text}
                onChange={(e) => onChange({ text: e.target.value })}
                rows={Math.max(2, draft.text.split('\n').length)}
                placeholder={'Що показати на екрані.\nПорожній рядок розділяє слайди.'}
                className="resize-none"
                disabled={!editable}
                aria-label="Текст оголошення"
              />
              {!draft.text.trim() && (
                <div className="mt-2">
                  <Switch
                    checked={draft.showTitle}
                    onChange={(showTitle) => onChange({ showTitle })}
                    label="Тексту немає — показувати на екрані назву (вимкнено — лише фон)"
                    disabled={!editable}
                  />
                </div>
              )}
            </div>
          )}
          {draft.type === 'TEXT' && editable && (
            <Button size="sm" onClick={onReplace}>
              <Music className="size-4" /> Замінити піснею
            </Button>
          )}
          {draft.type === 'VIDEO' && draft.youtube && (
            <div className="flex items-center gap-3">
              <img
                src={youtubePoster(draft.youtube.id)}
                alt=""
                className="h-16 rounded object-cover"
              />
              <Badge tone="accent">YouTube · без скачування</Badge>
            </div>
          )}
          {(draft.type === 'VIDEO' || draft.type === 'IMAGE') && draft.media?.thumbUrl && (
            <img src={draft.media.thumbUrl} alt="" className="h-16 rounded object-cover" />
          )}
          {draft.type === 'SONG' && draft.song && (
            <div className="flex flex-wrap gap-2">
              <Link href={`/songs/${draft.song.id}/edit`}>
                <Button size="sm" variant="ghost">
                  <Music className="size-4" /> Редагувати слова
                </Button>
              </Link>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setOrderOpen(!orderOpen)}
                aria-expanded={orderOpen}
              >
                <ListOrdered className="size-4" /> Порядок
              </Button>
            </div>
          )}
          {draft.type === 'SONG' && draft.song && (
            <label className="flex flex-wrap items-center gap-2 text-xs text-ink-mute">
              Тональність для співаків
              <Select
                value={String(draft.transpose)}
                onChange={(e) => onChange({ transpose: Number(e.target.value) })}
                className="h-8 w-44 text-xs"
                disabled={!editable}
                aria-label="Тональність"
              >
                {TRANSPOSE_RANGE.map((n) => {
                  const key = draft.song?.key
                    ? transposeChord(draft.song.key, n, usesGermanB(draft.song.key))
                    : null;
                  const step = n === 0 ? 'як у пісні' : n > 0 ? `+${n}` : `−${-n}`;
                  return (
                    <option key={n} value={n}>
                      {key ? `${key} (${step})` : step}
                    </option>
                  );
                })}
              </Select>
              {draft.song.hasChords ? (
                <Switch
                  checked={draft.showChords}
                  onChange={(showChords) => onChange({ showChords })}
                  label="Показувати акорди співакам"
                  disabled={!editable}
                />
              ) : (
                <span>акордів ще немає</span>
              )}
              {editable && (
                <Button size="sm" onClick={() => setChordsOpen(true)}>
                  {draft.song.hasChords ? 'Редагувати акорди' : 'Додати акорди'}
                </Button>
              )}
            </label>
          )}
          {orderOpen && draft.type === 'SONG' && (
            <OrderOverrideEditor
              draft={draft}
              onChange={(orderOverride) => onChange({ orderOverride })}
            />
          )}
          {editable && draft.type !== 'PRESENTATION' && (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={draft.themeId ?? ''}
                onChange={(e) => onChange({ themeId: e.target.value || null })}
                className="h-8 w-56 text-xs"
                aria-label="Тема оформлення"
              >
                <option value="">
                  {draft.type === 'SONG' ? 'Тема пісні / команди' : 'Тема команди'}
                </option>
                {themes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
              <Button size="sm" onClick={() => setBgOpen(true)}>
                <Film className="size-4" /> Фон
              </Button>
              {draft.style?.bgMediaId && (
                <Button size="sm" variant="ghost" onClick={onBackgroundToAll}>
                  Цей фон для всіх пісень
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setStyleOpen(true)}
                title="Свій фон, розмір і позиція тексту для цього елемента"
              >
                <Palette className="size-4" /> Стиль
                {draft.style && <Badge tone="accent">свій</Badge>}
              </Button>
            </div>
          )}
          {(editable || draft.stage) && (
            <StageNotesEditor
              value={draft.stage}
              onChange={(stage) => onChange({ stage })}
              disabled={!editable}
            />
          )}
          {(editable || draft.audio) && (
            <AudioCueEditor
              cue={draft.audio}
              onChange={(audio) => onChange({ audio })}
              following={following}
              disabled={!editable}
              removable={draft.type !== 'AUDIO'}
              onPickedYoutube={(info) => draft.type === 'AUDIO' && onChange({ title: info.title })}
              onPicked={(media) =>
                draft.type === 'AUDIO' &&
                onChange({
                  audio: draft.audio
                    ? { ...draft.audio, mediaId: media.id, start: 0, end: null }
                    : defaultCue(media.id),
                  title: media.name,
                  duration: media.duration ? Math.round(media.duration) : null,
                })
              }
            />
          )}
        </div>
      )}
      <MediaPicker
        open={bgOpen}
        onOpenChange={setBgOpen}
        title={`Фон: ${title}`}
        clearLabel="Як у темі"
        onPick={(media) => {
          const style = { ...draft.style };
          if (media) style.bgMediaId = media.id;
          else delete style.bgMediaId;
          onChange({ style: Object.keys(style).length > 0 ? style : null });
        }}
      />
      {draft.song && (
        <ChordsPasteDialog
          open={chordsOpen}
          onOpenChange={setChordsOpen}
          songId={draft.song.id}
          songTitle={draft.song.title}
          onSaved={(hasChords) => onChange({ song: { ...draft.song!, hasChords } })}
          onFallback={(text) =>
            onChange({
              stage: { notes: text.slice(0, 4000), mediaId: draft.stage?.mediaId ?? null },
            })
          }
        />
      )}
      <ItemStyleDialog
        open={styleOpen}
        onOpenChange={setStyleOpen}
        baseTheme={baseTheme}
        value={draft.style}
        onChange={(style) => onChange({ style })}
        sampleLines={sampleLines.length > 0 ? sampleLines : ['Текст']}
        title={title}
      />
    </div>
  );
}

/** «+» між пунктами: вставити саме сюди. */
function InsertLine({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-4 w-full items-center gap-2 text-transparent hover:text-accent focus-visible:text-accent"
      aria-label={label}
      title="Вставити сюди"
    >
      <span className="h-px flex-1 bg-transparent group-hover:bg-accent/50 group-focus-visible:bg-accent/50" />
      <Plus className="size-4" />
      <span className="h-px flex-1 bg-transparent group-hover:bg-accent/50 group-focus-visible:bg-accent/50" />
    </button>
  );
}

const audioDraft = (media: Media) =>
  blankDraft('AUDIO', {
    title: media.name,
    audio: defaultCue(media.id),
    duration: media.duration ? Math.round(media.duration) : null,
  });

function AddPanel({
  onAdd,
  countdownDefault,
  header,
}: {
  onAdd: (draft: DraftItem) => void;
  /** Дата служіння (datetime-local) — типовий момент для відліку. */
  countdownDefault: string;
  header?: ReactNode;
}) {
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [uploading, setUploading] = useState<string | null>(null);
  const [videoPicker, setVideoPicker] = useState(false);
  const [imagePicker, setImagePicker] = useState(false);
  const [blankPicker, setBlankPicker] = useState(false);
  const [youtubeOpen, setYoutubeOpen] = useState(false);
  const [audioPicker, setAudioPicker] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const songs = useSongs({ q, tag: '', page: 1 });

  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 250);
    return () => clearTimeout(timer);
  }, [input]);

  async function addSong(id: string) {
    try {
      onAdd(songDraft(await api.get(`/songs/${id}`, SongZ)));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  /** PPTX/PDF → завантаження → конвертація у worker-і → елемент сетліста. */
  async function addPresentation(file: File) {
    setUploading(file.name);
    try {
      const isPdf = file.name.toLowerCase().endsWith('.pdf');
      const mime = isPdf
        ? UPLOAD_RULES.presentation.mimes[0]!
        : UPLOAD_RULES.presentation.mimes[1]!;
      const key = await uploadFile(file, 'presentation', file.name, mime);
      const { jobId } = await api.post(
        '/import/presentation',
        { key, fileName: file.name },
        JobIdZ,
      );
      for (;;) {
        await sleep(1500);
        const job = await api.get(`/import/jobs/${jobId}`, ImportJobZ);
        if (job.status === 'failed')
          throw new Error(job.error ?? 'Не вдалося обробити презентацію');
        if (job.status === 'done') {
          const presentation = PresentationZ.parse(job.result);
          onAdd(
            blankDraft('PRESENTATION', {
              presentationJobId: jobId,
              presentation,
              title: presentation.name,
            }),
          );
          break;
        }
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  return (
    <Card className="p-4">
      {header ?? <h2 className="mb-3 font-semibold">Додати</h2>}
      <div className="relative mb-2">
        <Search
          className="pointer-events-none absolute top-3 left-3 size-4 text-ink-mute"
          aria-hidden
        />
        <Input
          type="search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Знайти пісню"
          className="pl-9"
          aria-label="Пошук пісні для додавання"
        />
      </div>
      <div className="max-h-80 overflow-y-auto rounded-lg border border-line">
        {!songs.data ? (
          <div className="flex justify-center p-4">
            <Spinner />
          </div>
        ) : songs.data.items.length === 0 ? (
          <p className="p-3 text-sm text-ink-mute">
            {q ? 'Нічого не знайдено.' : 'У бібліотеці ще немає пісень.'}{' '}
            <Link href="/songs/import" className="text-accent hover:underline">
              Додати пісню
            </Link>
          </p>
        ) : (
          songs.data.items.map((song) => (
            <button
              key={song.id}
              type="button"
              onClick={() => addSong(song.id)}
              className="flex w-full items-center gap-2 border-b border-line px-3 py-2 text-left last:border-b-0 hover:bg-raised"
            >
              <Plus className="size-4 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{song.title}</span>
                <span className="block truncate text-xs text-ink-mute">
                  {song.author ?? song.firstLine ?? ''}
                </span>
              </span>
            </button>
          ))
        )}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2">
        <Button onClick={() => setAudioPicker(true)} className="justify-start">
          <Headphones className="size-4" /> Музика (MP3, M4A, WAV, OGG)
        </Button>
        <Button
          onClick={() => onAdd(blankDraft('HEADER', { title: '' }))}
          className="justify-start"
          title="Підзаголовок у програмі, напр. «Прославлення»"
        >
          <Heading className="size-4" /> Розділ
        </Button>
        <Button
          onClick={() => onAdd(blankDraft('TEXT', { title: 'Оголошення' }))}
          className="justify-start"
        >
          <Megaphone className="size-4" /> Оголошення
        </Button>
        <Button
          onClick={() =>
            onAdd(
              blankDraft('SCRIPTURE', {
                scripture: { translation: '', reference: '', versesPerSlide: 0 },
              }),
            )
          }
          className="justify-start"
          title="Вірші з Біблії за посиланням, напр. «Ів 3:16-18»"
        >
          <BookOpen className="size-4" /> Писання
        </Button>
        <Button
          onClick={() =>
            onAdd(
              blankDraft('COUNTDOWN', {
                title: 'До початку служіння',
                countdownTo: new Date(countdownDefault || Date.now()).toISOString(),
              }),
            )
          }
          className="justify-start"
          title="Великий таймер до початку служіння; після нуля — «Починаємо!»"
        >
          <Timer className="size-4" /> Відлік до початку
        </Button>
        <Button
          onClick={() => setBlankPicker(true)}
          className="justify-start"
          title="Відео або фото без слів; музику додасте в самому пункті"
        >
          <Square className="size-4" /> Фон без слів (+ музика)
        </Button>
        <Button
          onClick={() => fileInput.current?.click()}
          loading={uploading !== null}
          className="justify-start"
        >
          {uploading === null && <FileUp className="size-4" />}
          {uploading ? 'Обробляю презентацію…' : 'Презентація (PDF, PPTX)'}
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".pdf,.pptx"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void addPresentation(file);
          }}
        />
        <Button onClick={() => setImagePicker(true)} className="justify-start">
          <ImageIcon className="size-4" /> Картинка (JPG, PNG)
        </Button>
        <Button onClick={() => setVideoPicker(true)} className="justify-start">
          <Film className="size-4" /> Відео (MP4, WebM)
        </Button>
        <Button
          onClick={() => setYoutubeOpen(true)}
          className="justify-start"
          title="Грає прямо з YouTube, нічого не скачується"
        >
          <Film className="size-4" /> Відео з YouTube (без скачування)
        </Button>
      </div>
      <AudioPicker
        open={audioPicker}
        onOpenChange={setAudioPicker}
        onPick={(media) => onAdd(audioDraft(media))}
        onPickYoutube={(info) =>
          onAdd(
            blankDraft('AUDIO', {
              title: info.title,
              audio: defaultCue('', { youtubeId: info.id, name: info.title, start: info.start }),
            }),
          )
        }
      />
      <YoutubeLinkDialog
        open={youtubeOpen}
        onOpenChange={setYoutubeOpen}
        onPick={(info) =>
          onAdd(
            blankDraft('VIDEO', {
              title: info.title,
              youtube: { id: info.id, start: info.start },
            }),
          )
        }
      />
      <MediaPicker
        open={blankPicker}
        onOpenChange={setBlankPicker}
        title="Фон без слів"
        clearLabel="Фон теми"
        onPick={(media) =>
          onAdd(
            blankDraft('BLANK', {
              title: media?.name ?? '',
              // слів немає, тож затемнювати фон не треба
              style: media ? { bgMediaId: media.id, bgOverlay: 0 } : null,
            }),
          )
        }
      />
      <MediaPicker
        open={imagePicker}
        onOpenChange={setImagePicker}
        imagesOnly
        title="Картинка для програми"
        clearLabel="Скасувати"
        onPick={(media) =>
          media &&
          onAdd(blankDraft('IMAGE', { mediaId: media.id, media: { ...media }, title: media.name }))
        }
      />
      <MediaPicker
        open={videoPicker}
        onOpenChange={setVideoPicker}
        videosOnly
        title="Відео для служіння"
        onPick={(media) => {
          if (media) {
            onAdd(
              blankDraft('VIDEO', { mediaId: media.id, media: { ...media }, title: media.name }),
            );
          }
        }}
      />
    </Card>
  );
}

function Editor({
  setlist,
  themes,
  editable,
  roomCode,
}: {
  setlist: Setlist;
  themes: Theme[];
  editable: boolean;
  roomCode: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const [items, setItems] = useState(() => toDrafts(setlist));
  const [name, setName] = useState(setlist.name);
  const [date, setDate] = useState(() => toLocalInput(setlist.date));
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [intro, setIntro] = useState<SetlistIntro | null>(setlist.intro);
  const introRef = useRef(intro);
  introRef.current = intro;
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set());
  /** Куди вставляти з діалогу: ключ пункту, '' — на початок, null — діалог закрито. */
  const [insertAt, setInsertAt] = useState<string | null>(null);
  /** Програма, вставлена текстом при створенні: забираємо один раз. */
  const [pasted] = useState(() => takePastedProgram(setlist.id));
  /** Пункт, який замінюють піснею. */
  const [replaceKey, setReplaceKey] = useState<string | null>(null);
  const [screensOpen, setScreensOpen] = useState(false);
  const [dropping, setDropping] = useState(false);
  const { upload, uploading } = useMediaUpload();
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const metaRef = useRef({ name, date });
  metaRef.current = { name, date };
  const dirty = useRef({ items: false, meta: false, intro: false });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const serverIds = useRef(new Map(setlist.items.map((i) => [i.id, i.id])));
  const revision = useRef(setlist.revision);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const [stale, setStale] = useState(false);
  const staleRef = useRef(false);
  const saveNow = useCallback(async () => {
    if (staleRef.current) return;
    const pending = { ...dirty.current };
    if (!pending.items && !pending.meta && !pending.intro) return;
    dirty.current = { items: false, meta: false, intro: false };
    setSaveState('saving');
    try {
      if (pending.meta && metaRef.current.name.trim() && metaRef.current.date) {
        await api.patch(`/setlists/${setlist.id}`, {
          name: metaRef.current.name.trim(),
          date: new Date(metaRef.current.date).toISOString(),
        });
      }
      if (pending.intro) await api.patch(`/setlists/${setlist.id}`, { intro: introRef.current });
      if (pending.items) {
        const sent = itemsRef.current.filter((d) => !d.pending);
        const saved = await api.put(
          `/setlists/${setlist.id}/items`,
          { items: toInput(sent), baseRevision: revision.current },
          SetlistZ,
        );
        revision.current = saved.revision;
        sent.forEach((d, i) => {
          const id = saved.items[i]?.id;
          if (id) serverIds.current.set(d.key, id);
        });
        setItems((current) =>
          applySaved(
            current,
            sent.map((d) => d.key),
            saved,
          ),
        );
      }
      void queryClient.invalidateQueries({ queryKey: keys.setlists });
      void queryClient.invalidateQueries({ queryKey: keys.setlist(setlist.id) });
      setSaveState(
        dirty.current.items || dirty.current.meta || dirty.current.intro ? 'dirty' : 'saved',
      );
    } catch (err) {
      dirty.current = {
        items: dirty.current.items || pending.items,
        meta: dirty.current.meta || pending.meta,
        intro: dirty.current.intro || pending.intro,
      };
      setSaveState('error');
      if (err instanceof ApiError && err.status === 409) {
        staleRef.current = true;
        setStale(true);
      } else toast.error(errorMessage(err));
    }
  }, [queryClient, setlist.id]);
  /** Збереження йдуть по черзі: друге чекає, доки завершиться перше. */
  const save = useCallback(() => {
    saving.current = saving.current.then(saveNow);
    return saving.current;
  }, [saveNow]);

  // Автозбереження: через 0,7 с після останньої зміни.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedule = useCallback(
    (what: 'items' | 'meta' | 'intro') => {
      dirty.current[what] = true;
      setSaveState('dirty');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SAVE_DELAY_MS);
    },
    [save],
  );
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  // Сторінка екрана має відкритися за лічені секунди — прогріваємо її заздалегідь.
  useEffect(() => warmDisplayRoute(roomCode), [roomCode]);

  // Скасування: знімки списку до кожної зміни (набір тексту поспіль — один крок).
  const past = useRef<DraftItem[][]>([]);
  const future = useRef<DraftItem[][]>([]);
  const lastEdit = useRef({ key: '', at: 0 });
  const [, bumpHistory] = useState(0);

  /** @param mergeKey зміни з тим самим ключем поспіль об'єднуються в один крок скасування. */
  const change = (updater: (items: DraftItem[]) => DraftItem[], mergeKey = '') => {
    const now = Date.now();
    const merge =
      mergeKey !== '' && lastEdit.current.key === mergeKey && now - lastEdit.current.at < 1000;
    if (!merge) past.current = [...past.current.slice(-49), itemsRef.current];
    future.current = [];
    lastEdit.current = { key: mergeKey, at: now };
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
    schedule('items');
    bumpHistory((n) => n + 1);
  };

  const travel = (from: typeof past, to: typeof future) => {
    const snapshot = from.current.at(-1);
    if (!snapshot) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, itemsRef.current];
    lastEdit.current = { key: '', at: 0 };
    // Пункти, що ще імпортувалися, повертаємо вже готовими.
    const current = new Map(itemsRef.current.map((d) => [d.key, d]));
    const next = restoreIds(snapshot, serverIds.current).map((d) =>
      d.pending ? (current.get(d.key) ?? d) : d,
    );
    itemsRef.current = next;
    setItems(next);
    schedule('items');
    bumpHistory((n) => n + 1);
  };
  const undo = () => travel(past, future);
  const redo = () => travel(future, past);
  const historyKeys = useRef({ undo, redo });
  historyKeys.current = { undo, redo };
  useEffect(() => {
    if (!editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      // У полях діє звичайне скасування браузера.
      const el = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) {
        const typed = el as HTMLInputElement;
        if (typed.type !== 'range' && typed.value !== '') return;
      }
      if (document.querySelector('[role=dialog]')) return;
      const z = e.code === 'KeyZ';
      if (!z && e.code !== 'KeyY') return;
      e.preventDefault();
      if (z && !e.shiftKey) historyKeys.current.undo();
      else historyKeys.current.redo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editable]);

  /** Додати пункти; новий пункт із власними полями одразу розгортається. */
  const add = (drafts: DraftItem[], afterKey: string | null = null) => {
    change((current) => insertAfter(current, drafts, afterKey));
    // Вставлену цілком програму лишаємо згорнутою.
    const expand = drafts.filter(
      (d) =>
        drafts.length === 1 &&
        ['TEXT', 'SCRIPTURE', 'COUNTDOWN', 'AUDIO', 'BLANK'].includes(d.type),
    );
    if (expand.length > 0) setOpenKeys((open) => new Set([...open, ...expand.map((d) => d.key)]));
  };
  const toggleOpen = (key: string) =>
    setOpenKeys((open) => {
      const next = new Set(open);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  async function dropAudio(files: File[]) {
    const added = await upload(files);
    if (added.length > 0) add(added.map(audioDraft));
  }

  async function saveAsTemplate() {
    try {
      await save();
      await api.post(`/setlists/${setlist.id}/duplicate`, { asTemplate: true }, SetlistZ);
      await queryClient.invalidateQueries({ queryKey: keys.setlists });
      toast.success('Збережено як шаблон. Він є у вкладці «Шаблони» і в «Нове служіння».');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  /** Зміна без окремого кроку скасування (готова пісня на місці тимчасового рядка). */
  const update = (updater: (items: DraftItem[]) => DraftItem[]) => {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
    schedule('items');
  };

  /** Тимчасовий рядок швидкого додавання → готова пісня або помилка. */
  const resolve = (key: string, next: DraftItem | { error: string }) =>
    update((current) =>
      current.map((d) =>
        d.key !== key
          ? d
          : 'error' in next
            ? { ...d, pending: { label: d.pending?.label ?? '', error: next.error } }
            : {
                ...next,
                duration: next.duration ?? d.duration,
                audio: next.audio ?? d.audio,
                skipped: d.skipped,
              },
      ),
    );

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    change((current) => {
      const from = current.findIndex((d) => d.key === active.id);
      const to = current.findIndex((d) => d.key === over.id);
      return from === -1 || to === -1 ? current : arrayMove(current, from, to);
    });
  }

  /** Як у PowerPoint: екран одразу відкривається на другому моніторі, пульт — у цій вкладці. */
  async function startShow() {
    if (timer.current) clearTimeout(timer.current);
    void openDisplayWindow(roomCode);
    await save();
    router.push(`/control/${setlist.id}?start=1`);
  }

  async function duplicate() {
    try {
      await save();
      const copy = await api.post(`/setlists/${setlist.id}/duplicate`, {}, SetlistZ);
      await queryClient.invalidateQueries({ queryKey: keys.setlists });
      toast.success('Створено копію на наступне служіння');
      router.push(`/setlists/${copy.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function remove() {
    try {
      await api.del(`/setlists/${setlist.id}`);
      await queryClient.invalidateQueries({ queryKey: keys.setlists });
      router.push('/setlists');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const numbered = items.filter((d) => d.type !== 'HEADER' && !d.skipped);
  const startMs = date ? new Date(date).getTime() : NaN;
  const plan = planSchedule(items, startMs);
  const planned = plan.total > 0 && !Number.isNaN(startMs);
  const insertTitle =
    insertAt === ''
      ? 'Вставити на початок'
      : `Вставити після «${draftTitle(items.find((d) => d.key === insertAt) ?? blankDraft('BLANK'))}»`;

  const saveLabel = {
    saved: 'Збережено',
    dirty: 'Є незбережені зміни',
    saving: 'Зберігаю…',
    error: 'Не збережено',
  }[saveState];

  return (
    <>
      <div className="mb-6">
        <Link
          href="/setlists"
          className="mb-3 inline-flex items-center gap-1 text-sm text-ink-mute hover:text-ink"
        >
          <ArrowLeft className="size-4" /> Усі служіння
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              schedule('meta');
            }}
            disabled={!editable}
            className="h-11 min-w-60 flex-1 text-lg font-semibold"
            aria-label="Назва служіння"
          />
          <Input
            type="datetime-local"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              schedule('meta');
            }}
            disabled={!editable}
            className="h-11 w-56"
            aria-label="Дата і час"
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {setlist.isTemplate ? (
            <Badge tone="accent">Шаблон</Badge>
          ) : (
            <Button variant="primary" onClick={startShow}>
              <Play className="size-4" /> Почати показ
            </Button>
          )}
          {!setlist.isTemplate && (
            <Button
              onClick={() => setScreensOpen(true)}
              title="Який монітор що показує, екран для співаків"
            >
              <Monitor className="size-4" /> Екрани
            </Button>
          )}
          <ExportButton kind="setlist" id={setlist.id} />
          {editable && (
            <>
              <Button onClick={duplicate}>
                <Copy className="size-4" /> {setlist.isTemplate ? 'Створити служіння' : 'Дублювати'}
              </Button>
              {!setlist.isTemplate && (
                <Button onClick={saveAsTemplate}>
                  <BookmarkPlus className="size-4" /> Зберегти як шаблон
                </Button>
              )}
              <Button
                variant="ghost"
                className="px-2.5"
                onClick={undo}
                disabled={past.current.length === 0}
                title="Скасувати (Ctrl/⌘+Z)"
                aria-label="Скасувати зміну"
              >
                <Undo2 className="size-4" />
              </Button>
              <Button
                variant="ghost"
                className="px-2.5"
                onClick={redo}
                disabled={future.current.length === 0}
                title="Повернути (Ctrl/⌘+Shift+Z)"
                aria-label="Повернути зміну"
              >
                <Redo2 className="size-4" />
              </Button>
              <Button
                variant="ghost"
                className="hover:text-danger"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="size-4" /> Видалити
              </Button>
              <span
                className={cn(
                  'ml-auto flex items-center gap-1.5 text-sm',
                  saveState === 'error' ? 'text-danger' : 'text-ink-mute',
                )}
                aria-live="polite"
              >
                {saveState === 'saved' && <Check className="size-4 text-ok" aria-hidden />}
                {saveState === 'saving' && <Spinner className="size-4" />}
                {saveLabel}
              </span>
            </>
          )}
        </div>
        {stale && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
          >
            <span className="flex-1">
              Програму змінили в іншому вікні. Останні зміни тут не збережено, щоб не стерти чужі.
            </span>
            <Button size="sm" onClick={() => location.reload()}>
              Оновити сторінку
            </Button>
          </div>
        )}
        <ProjectorSetup variant="banner" />
      </div>

      <div className={cn('grid gap-6', editable && 'lg:grid-cols-[minmax(0,1fr)_20rem]')}>
        <section
          aria-label="Елементи сетліста"
          className={cn(
            'rounded-xl',
            dropping && 'outline-2 outline-offset-4 outline-accent outline-dashed',
          )}
          onDragOver={(e) => {
            if (!editable || !e.dataTransfer.types.includes('Files')) return;
            e.preventDefault();
            setDropping(true);
          }}
          onDragLeave={(e) =>
            !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false)
          }
          onDrop={(e) => {
            if (!editable) return;
            e.preventDefault();
            setDropping(false);
            const files = [...e.dataTransfer.files].filter(isAudioFile);
            if (files.length > 0) void dropAudio(files);
            else if (e.dataTransfer.files.length > 0)
              toast.info('Сюди можна перетягнути музику: MP3, M4A, WAV або OGG.');
          }}
        >
          {editable && (
            <IntroEditor
              setlistId={setlist.id}
              setlistName={name}
              date={Number.isNaN(startMs) ? setlist.date : new Date(startMs).toISOString()}
              intro={intro}
              onChange={(next) => {
                setIntro(next);
                introRef.current = next;
                schedule('intro');
              }}
              themes={themes}
              itemTitles={numbered.map(draftTitle)}
            />
          )}
          <div className="mb-1 flex flex-wrap items-center gap-3 px-1 text-xs text-ink-mute">
            <span>{plural(numbered.length, 'пункт', 'пункти', 'пунктів')}</span>
            {planned && (
              <span>
                разом {formatTime(plan.total)} · кінець о {clock(startMs + plan.total * 1000)}
              </span>
            )}
            {uploading > 0 && <span className="text-accent">Завантажую музику…</span>}
            {items.length > 0 && (
              <button
                type="button"
                className="ml-auto text-accent hover:underline"
                onClick={() =>
                  setOpenKeys(openKeys.size > 0 ? new Set() : new Set(items.map((d) => d.key)))
                }
              >
                {openKeys.size > 0 ? 'Згорнути всі' : 'Розгорнути всі'}
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-ink-mute">
              Сценарій порожній.{' '}
              {editable ? 'Почніть друкувати назву пісні нижче або вставте посилання.' : ''}
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext
                items={items.map((d) => d.key)}
                strategy={verticalListSortingStrategy}
              >
                <div>
                  {editable && (
                    <InsertLine label="Вставити на початок" onClick={() => setInsertAt('')} />
                  )}
                  {items.map((draft, index) => (
                    <div key={draft.key}>
                      <ItemRow
                        number={items.slice(0, index + 1).filter((d) => d.type !== 'HEADER').length}
                        startsAt={planned && draft.type !== 'HEADER' ? plan.starts[index]! : null}
                        following={items
                          .slice(index)
                          .filter((d) => d.type !== 'HEADER' && !d.skipped)
                          .map(draftTitle)}
                        open={openKeys.has(draft.key)}
                        onToggle={() => toggleOpen(draft.key)}
                        onReplace={() => setReplaceKey(draft.key)}
                        onBackgroundToAll={() => {
                          const bgMediaId = draft.style?.bgMediaId;
                          if (!bgMediaId) return;
                          change((current) =>
                            current.map((d) =>
                              d.type === 'SONG' ? { ...d, style: { ...d.style, bgMediaId } } : d,
                            ),
                          );
                          const songs = items.filter((d) => d.type === 'SONG').length;
                          toast.success(
                            `Фон поставлено: ${plural(songs, 'пісня', 'пісні', 'пісень')}`,
                          );
                        }}
                        onDuplicate={() => add([cloneDraft(draft)], draft.key)}
                        draft={draft}
                        index={index}
                        themes={themes}
                        defaultThemeId={me?.team.defaultThemeId ?? null}
                        editable={editable}
                        onChange={(patch) =>
                          change(
                            (current) =>
                              current.map((d) => (d.key === draft.key ? { ...d, ...patch } : d)),
                            `${draft.key}:${Object.keys(patch).join()}`,
                          )
                        }
                        onRemove={() =>
                          change((current) => current.filter((d) => d.key !== draft.key))
                        }
                      />
                      {editable && (
                        <InsertLine
                          label={`Вставити після елемента ${index + 1}`}
                          onClick={() => setInsertAt(draft.key)}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
          {editable && (
            <div className="mt-3">
              <QuickAddBar onAdd={(drafts) => add(drafts)} onResolve={resolve} initial={pasted} />
              <p className="mt-1.5 px-1 text-xs text-ink-mute">
                Enter — додати і писати наступну. Посилання імпортуються у фоні; кілька рядків можна
                вставити одразу.
              </p>
            </div>
          )}
        </section>
        {editable && (
          <aside className="lg:sticky lg:top-20 lg:self-start">
            <AddPanel onAdd={(draft) => add([draft])} countdownDefault={date} />
          </aside>
        )}
      </div>

      <Dialog
        open={insertAt !== null}
        onOpenChange={(open) => !open && setInsertAt(null)}
        title={insertTitle}
      >
        {insertAt !== null && (
          <AddPanel
            header={<></>}
            onAdd={(draft) => {
              add([draft], insertAt);
              setInsertAt(null);
            }}
            countdownDefault={date}
          />
        )}
      </Dialog>

      <Dialog
        open={replaceKey !== null}
        onOpenChange={(open) => !open && setReplaceKey(null)}
        title="Замінити піснею"
        description="Знайдіть пісню в бібліотеці або вставте посилання чи текст."
      >
        <div className="min-h-72">
          {replaceKey !== null && (
            <QuickAddBar
              onAdd={([first, ...rest]) => {
                if (!first) return;
                change((current) =>
                  current.flatMap((d) =>
                    d.key === replaceKey
                      ? [
                          { ...first, duration: d.duration, audio: d.audio, skipped: d.skipped },
                          ...rest,
                        ]
                      : [d],
                  ),
                );
                setReplaceKey(null);
              }}
              onResolve={resolve}
            />
          )}
        </div>
      </Dialog>

      <ScreensDialog open={screensOpen} onOpenChange={setScreensOpen} />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Видалити «${name}»?`}
        text="Пісні в бібліотеці залишаться."
        onConfirm={remove}
      />
    </>
  );
}

export default function SetlistPage() {
  const { id } = useParams<{ id: string }>();
  const { data: me } = useMe();
  const setlist = useSetlist(id);
  const themes = useThemes();

  if (setlist.error) return <ErrorNote>{errorMessage(setlist.error)}</ErrorNote>;
  if (!setlist.data || !themes.data || !me) return <PageLoading />;
  return (
    <Editor
      key={setlist.data.id}
      setlist={setlist.data}
      themes={themes.data}
      editable={canEdit(me.role)}
      roomCode={me.team.roomCode}
    />
  );
}
