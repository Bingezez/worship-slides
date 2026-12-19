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
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, Combine, Plus, Scissors, Trash2, Wand2, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  DEFAULT_THEME,
  FALLBACK_THEME,
  SECTION_LABELS,
  SECTION_TYPES,
  type SectionType,
  type Theme,
} from '@ws/shared';
import { textToSlides } from '@ws/slide-engine';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import { Badge, Button, Card, Field, Input, Select, Textarea } from '@/components/ui';
import {
  addSection,
  appendToOrder,
  displayLabel,
  mergeWithNext,
  moveInOrder,
  moveSection,
  numbering,
  previewDeck,
  removeFromOrder,
  removeSection,
  resplitAll,
  setSectionLabel,
  setSectionText,
  setSectionType,
  splitSectionAt,
  type EditorSection,
  type EditorSong,
  type OrderEntry,
} from '@/lib/song-editor';
import { plural } from '@/lib/utils';

type Props = {
  value: EditorSong;
  onChange: (song: EditorSong) => void;
  themes: Theme[];
  /** Тема команди за замовчуванням — для прев'ю, якщо в пісні тему не вибрано. */
  defaultThemeId: string | null;
};

function OrderChip({
  entry,
  code,
  onRemove,
}: {
  entry: OrderEntry;
  code: string;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.key,
  });
  return (
    <span
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
      }}
      className="inline-flex items-center rounded-lg border border-line bg-raised text-sm"
    >
      <button
        type="button"
        className="cursor-grab touch-none py-1 pr-1 pl-2.5 font-mono font-semibold active:cursor-grabbing"
        aria-label={`Перетягнути ${code}`}
        {...attributes}
        {...listeners}
      >
        {code}
      </button>
      <button
        type="button"
        onClick={onRemove}
        className="rounded-r-lg px-1.5 py-1.5 text-ink-mute hover:bg-line hover:text-ink"
        aria-label={`Прибрати ${code} з порядку`}
      >
        <X className="size-3.5" />
      </button>
    </span>
  );
}

function SectionCard({
  section,
  code,
  autoLabel,
  isFirst,
  isLast,
  onChange,
  value,
}: {
  section: EditorSection;
  code: string;
  autoLabel: string;
  isFirst: boolean;
  isLast: boolean;
  value: EditorSong;
  onChange: (song: EditorSong) => void;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const slides = textToSlides(section.text);
  const rows = Math.max(3, section.text.split('\n').length + 1);
  const iconButton = 'size-8 px-0';

  return (
    <Card className="p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Badge tone="accent" className="font-mono">
          {code}
        </Badge>
        <Select
          value={section.type}
          onChange={(e) =>
            onChange(setSectionType(value, section.uid, e.target.value as SectionType))
          }
          className="h-8 w-40"
          aria-label="Тип секції"
        >
          {SECTION_TYPES.map((type) => (
            <option key={type} value={type}>
              {SECTION_LABELS[type]}
            </option>
          ))}
        </Select>
        <Input
          value={section.customLabel ? section.label : ''}
          placeholder={autoLabel}
          onChange={(e) => onChange(setSectionLabel(value, section.uid, e.target.value))}
          className="h-8 min-w-28 flex-1"
          aria-label="Назва секції"
        />
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="sm"
            className={iconButton}
            disabled={isFirst}
            title="Вище"
            onClick={() => onChange(moveSection(value, section.uid, -1))}
          >
            <ArrowUp className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={iconButton}
            disabled={isLast}
            title="Нижче"
            onClick={() => onChange(moveSection(value, section.uid, 1))}
          >
            <ArrowDown className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={iconButton}
            title="Розділити на дві секції в позиції курсора"
            onClick={() =>
              onChange(splitSectionAt(value, section.uid, textarea.current?.selectionStart ?? 0))
            }
          >
            <Scissors className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={iconButton}
            disabled={isLast}
            title="Злити з наступною секцією"
            onClick={() => onChange(mergeWithNext(value, section.uid))}
          >
            <Combine className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={`${iconButton} hover:text-danger`}
            title="Видалити секцію"
            disabled={value.sections.length <= 1}
            onClick={() => onChange(removeSection(value, section.uid))}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>
      <Textarea
        ref={textarea}
        value={section.text}
        rows={rows}
        onChange={(e) => onChange(setSectionText(value, section.uid, e.target.value))}
        placeholder={'Рядки секції.\nПорожній рядок розділяє слайди.'}
        className="resize-none font-mono text-[13px]"
        aria-label={`Текст секції ${code}`}
      />
      <div className="mt-1.5 text-xs text-ink-mute">
        {slides.length > 0
          ? plural(slides.length, 'слайд', 'слайди', 'слайдів')
          : 'Порожня секція не збережеться'}
      </div>
    </Card>
  );
}

export function SongEditor({ value, onChange, themes, defaultThemeId }: Props) {
  const auto = useMemo(() => numbering(value.sections), [value.sections]);
  const deck = useMemo(() => previewDeck(value), [value]);
  const theme =
    themes.find((t) => t.id === value.themeId) ??
    themes.find((t) => t.id === defaultThemeId) ??
    FALLBACK_THEME;
  const [split, setSplit] = useState({ maxLines: theme.maxLines, maxChars: theme.maxChars });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const set = <K extends keyof EditorSong>(key: K, v: EditorSong[K]) =>
    onChange({ ...value, [key]: v });

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = value.order.findIndex((e) => e.key === active.id);
    const to = value.order.findIndex((e) => e.key === over.id);
    onChange(moveInOrder(value, from, to));
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="space-y-6">
        <Card className="grid gap-4 p-4 sm:grid-cols-2">
          <Field label="Назва" className="sm:col-span-2">
            <Input
              value={value.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder="Назва пісні"
            />
          </Field>
          <Field label="Автор">
            <Input value={value.author} onChange={(e) => set('author', e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Тональність">
              <Input
                value={value.key}
                onChange={(e) => set('key', e.target.value)}
                placeholder="напр. G"
              />
            </Field>
            <Field label="Темп, BPM">
              <Input
                type="number"
                min={20}
                max={400}
                value={value.tempo}
                onChange={(e) => set('tempo', e.target.value)}
                placeholder="140"
              />
            </Field>
          </div>
          <Field label="Теги" hint="Через кому">
            <Input
              value={value.tags}
              onChange={(e) => set('tags', e.target.value)}
              placeholder="хвала, поклоніння"
            />
          </Field>
          <Field label="Номер CCLI" hint="Рядок ліцензії на останньому слайді">
            <Input value={value.ccliNumber} onChange={(e) => set('ccliNumber', e.target.value)} />
          </Field>
          <Field label="Відео (YouTube)" className="sm:col-span-2">
            <Input
              type="url"
              value={value.videoUrl}
              onChange={(e) => set('videoUrl', e.target.value)}
              placeholder="https://www.youtube.com/watch?v=…"
            />
          </Field>
          <Field label="Тема оформлення" className="sm:col-span-2">
            <Select
              value={value.themeId ?? ''}
              onChange={(e) => set('themeId', e.target.value || null)}
            >
              <option value="">Тема команди за замовчуванням</option>
              {themes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        </Card>

        <section aria-labelledby="sections-title">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <h2 id="sections-title" className="text-lg font-semibold">
              Секції
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs text-ink-mute">
                Рядків на слайд
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={split.maxLines}
                  onChange={(e) =>
                    setSplit((s) => ({ ...s, maxLines: Number(e.target.value) || 1 }))
                  }
                  className="mt-1 h-8 w-24"
                />
              </label>
              <label className="text-xs text-ink-mute">
                Символів у рядку
                <Input
                  type="number"
                  min={10}
                  max={120}
                  value={split.maxChars}
                  onChange={(e) =>
                    setSplit((s) => ({
                      ...s,
                      maxChars: Number(e.target.value) || DEFAULT_THEME.maxChars,
                    }))
                  }
                  className="mt-1 h-8 w-24"
                />
              </label>
              <Button
                size="sm"
                onClick={() => onChange(resplitAll(value, split))}
                title="Перерахувати слайди всіх секцій"
              >
                <Wand2 className="size-4" /> Розбити заново
              </Button>
            </div>
          </div>
          <div className="space-y-3">
            {value.sections.map((section, i) => (
              <SectionCard
                key={section.uid}
                section={section}
                code={auto.get(section.uid)!.code}
                autoLabel={auto.get(section.uid)!.label}
                isFirst={i === 0}
                isLast={i === value.sections.length - 1}
                value={value}
                onChange={onChange}
              />
            ))}
          </div>
          <Button className="mt-3" onClick={() => onChange(addSection(value))}>
            <Plus className="size-4" /> Додати секцію
          </Button>
        </section>

        <section aria-labelledby="order-title">
          <h2 id="order-title" className="mb-1 text-lg font-semibold">
            Порядок виконання
          </h2>
          <p className="mb-3 text-sm text-ink-mute">
            Перетягуйте, щоб змінити порядок. Секцію можна повторити.
          </p>
          <Card className="p-3">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext
                items={value.order.map((e) => e.key)}
                strategy={horizontalListSortingStrategy}
              >
                <div className="flex min-h-9 flex-wrap gap-2">
                  {value.order.length === 0 && (
                    <span className="py-1.5 text-sm text-ink-mute">
                      Порожньо — секції підуть за списком.
                    </span>
                  )}
                  {value.order.map((entry) => (
                    <OrderChip
                      key={entry.key}
                      entry={entry}
                      code={auto.get(entry.uid)?.code ?? '?'}
                      onRemove={() => onChange(removeFromOrder(value, entry.key))}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
              <span className="mr-1 text-xs text-ink-mute">Додати:</span>
              {value.sections.map((section) => (
                <Button
                  key={section.uid}
                  size="sm"
                  variant="ghost"
                  className="h-7 border border-dashed border-line font-mono"
                  onClick={() => onChange(appendToOrder(value, section.uid))}
                  title={displayLabel(section, auto)}
                >
                  + {auto.get(section.uid)!.code}
                </Button>
              ))}
            </div>
          </Card>
        </section>
      </div>

      <aside
        className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto"
        aria-label="Прев'ю слайдів"
      >
        <h2 className="mb-3 text-lg font-semibold">
          Слайди <span className="text-sm font-normal text-ink-mute">· {deck.length}</span>
        </h2>
        {deck.length === 0 ? (
          <p className="text-sm text-ink-mute">Додайте текст, щоб побачити слайди.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-1 xl:grid-cols-2">
            {deck.map((slide) => (
              <figure key={slide.index} className="overflow-hidden rounded-lg border border-line">
                <SlideRenderer
                  mode="thumb"
                  theme={theme}
                  slide={{
                    kind: 'lyrics',
                    lines: slide.lines,
                    sectionCode: slide.sectionCode,
                    sectionLabel: slide.sectionLabel,
                    isFirstOfSection: slide.isFirstOfSection,
                  }}
                />
                <figcaption className="truncate bg-surface px-2 py-1 text-xs text-ink-mute">
                  {slide.index + 1}. {slide.sectionLabel}
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
