'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ImageIcon, Plus, Star, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  DEFAULT_THEME,
  TeamZ,
  THEME_FONTS,
  ThemeZ,
  type LiveSlide,
  type Media,
  type Theme,
  type ThemeFields,
} from '@ws/shared';
import { MediaPicker } from '@/components/media/MediaPicker';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  ErrorNote,
  Field,
  Input,
  PageHeader,
  PageLoading,
  Select,
  Switch,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { canEdit } from '@/lib/auth';
import { keys, useMe, useThemes } from '@/lib/queries';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const SAMPLE: LiveSlide = {
  kind: 'lyrics',
  lines: [
    'Свят, свят, свят Господь Саваоф',
    'Вся земля повна слави Його',
    'Осанна на висоті',
    'Благословен, хто йде в Імʼя Господнє',
  ],
  sectionCode: 'C',
  sectionLabel: 'Приспів',
  isFirstOfSection: true,
};

function Range({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex justify-between text-sm font-medium text-ink-soft">
        {label}
        <span className="text-ink-mute tabular-nums">
          {value}
          {unit}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-accent"
      />
    </label>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <span className="mb-1.5 block text-sm font-medium text-ink-soft">{label}</span>
      <div className="flex gap-1 rounded-lg bg-bg p-1" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex-1 rounded-md px-2 py-1.5 text-sm transition-colors',
              value === o.value ? 'bg-raised font-medium text-ink' : 'text-ink-mute hover:text-ink',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ThemesPage() {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const editable = canEdit(me?.role);
  const themes = useThemes();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Theme | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const list = themes.data;
  const defaultId = me?.team.defaultThemeId ?? null;

  // Вибираємо тему: збережений вибір → тема команди → перша.
  useEffect(() => {
    if (!list || dirty) return;
    const current =
      list.find((t) => t.id === selectedId) ??
      list.find((t) => t.id === defaultId) ??
      list[0] ??
      null;
    setSelectedId(current?.id ?? null);
    setDraft(current);
  }, [list, selectedId, defaultId, dirty]);

  const update = <K extends keyof ThemeFields>(key: K, value: ThemeFields[K]) => {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
    setDirty(true);
  };

  function select(theme: Theme) {
    if (dirty && !window.confirm('Є незбережені зміни в темі. Відкинути їх?')) return;
    setDirty(false);
    setSelectedId(theme.id);
    setDraft(theme);
  }

  async function create() {
    try {
      const created = await api.post(
        '/themes',
        { ...DEFAULT_THEME, name: `Тема ${(list?.length ?? 0) + 1}` },
        ThemeZ,
      );
      await queryClient.invalidateQueries({ queryKey: keys.themes });
      await queryClient.invalidateQueries({ queryKey: keys.me });
      setDirty(false);
      setSelectedId(created.id);
      setDraft(created);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const { id, bgMedia: _bgMedia, ...fields } = draft;
      const saved = await api.patch(`/themes/${id}`, fields, ThemeZ);
      setDraft(saved);
      setDirty(false);
      await queryClient.invalidateQueries({ queryKey: keys.themes });
      toast.success('Тему збережено');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!draft) return;
    try {
      await api.del(`/themes/${draft.id}`);
      setDirty(false);
      setSelectedId(null);
      setConfirmDelete(false);
      await queryClient.invalidateQueries({ queryKey: keys.themes });
      await queryClient.invalidateQueries({ queryKey: keys.me });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function makeDefault() {
    if (!draft) return;
    try {
      await api.patch('/team', { defaultThemeId: draft.id }, TeamZ);
      await queryClient.invalidateQueries({ queryKey: keys.me });
      toast.success(`«${draft.name}» тепер тема за замовчуванням`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  function pickBackground(media: Media | null) {
    setDraft((d) =>
      d
        ? {
            ...d,
            bgMediaId: media?.id ?? null,
            bgMedia: media
              ? { id: media.id, type: media.type, url: media.url, thumbUrl: media.thumbUrl }
              : null,
          }
        : d,
    );
    setDirty(true);
  }

  if (themes.error) return <ErrorNote>{errorMessage(themes.error)}</ErrorNote>;
  if (!list || !me) return <PageLoading />;

  return (
    <>
      <PageHeader
        title="Теми"
        subtitle="Шрифт, розмір, колір і фон слайдів. Пріоритет: елемент сетліста → пісня → тема команди."
        actions={
          editable && (
            <Button variant="primary" onClick={create}>
              <Plus className="size-4" /> Нова тема
            </Button>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav
          className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible"
          aria-label="Список тем"
        >
          {list.map((theme) => (
            <button
              key={theme.id}
              type="button"
              onClick={() => select(theme)}
              aria-current={theme.id === selectedId ? 'true' : undefined}
              className={cn(
                'w-44 shrink-0 overflow-hidden rounded-xl border text-left transition-colors lg:w-full',
                theme.id === selectedId ? 'border-accent' : 'border-line hover:border-line-strong',
              )}
            >
              <SlideRenderer
                mode="thumb"
                theme={theme.id === draft?.id ? draft : theme}
                slide={SAMPLE}
              />
              <div className="flex items-center gap-1.5 bg-surface px-2.5 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  {theme.id === draft?.id ? draft.name : theme.name}
                </span>
                {theme.id === defaultId && (
                  <Star
                    className="size-3.5 shrink-0 fill-accent text-accent"
                    aria-label="Тема за замовчуванням"
                  />
                )}
              </div>
            </button>
          ))}
          {list.length === 0 && <p className="text-sm text-ink-mute">Тем ще немає.</p>}
        </nav>

        {draft && (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="xl:sticky xl:top-20 xl:self-start">
              <div className="overflow-hidden rounded-xl border border-line">
                <SlideRenderer mode="preview" theme={draft} slide={SAMPLE} />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {draft.id === defaultId ? (
                  <Badge tone="accent">
                    <Star className="size-3 fill-accent" /> Тема команди за замовчуванням
                  </Badge>
                ) : (
                  me.role === 'ADMIN' && (
                    <Button size="sm" onClick={makeDefault}>
                      <Star className="size-4" /> Зробити темою за замовчуванням
                    </Button>
                  )
                )}
                <div className="flex-1" />
                {editable && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="hover:text-danger"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 className="size-4" /> Видалити
                    </Button>
                    <Button variant="primary" onClick={save} loading={saving} disabled={!dirty}>
                      Зберегти
                    </Button>
                  </>
                )}
              </div>
            </div>

            <fieldset disabled={!editable} className="min-w-0">
              <Card className="space-y-4 p-4">
                <Field label="Назва">
                  <Input value={draft.name} onChange={(e) => update('name', e.target.value)} />
                </Field>
                <Field label="Шрифт" hint="Шрифти вбудовані й працюють без інтернету">
                  <Select
                    value={draft.fontFamily}
                    onChange={(e) => update('fontFamily', e.target.value)}
                  >
                    {THEME_FONTS.map((font) => (
                      <option key={font} value={font}>
                        {font}
                      </option>
                    ))}
                    {!THEME_FONTS.includes(draft.fontFamily as (typeof THEME_FONTS)[number]) && (
                      <option value={draft.fontFamily}>{draft.fontFamily}</option>
                    )}
                  </Select>
                </Field>
                <Range
                  label="Розмір"
                  value={draft.fontSize}
                  min={36}
                  max={140}
                  step={2}
                  unit=" px"
                  onChange={(v) => update('fontSize', v)}
                />
                <Range
                  label="Насиченість"
                  value={draft.fontWeight}
                  min={300}
                  max={900}
                  step={100}
                  onChange={(v) => update('fontWeight', v)}
                />
                <Range
                  label="Міжрядковий інтервал"
                  value={draft.lineHeight}
                  min={1}
                  max={1.8}
                  step={0.05}
                  onChange={(v) => update('lineHeight', Number(v.toFixed(2)))}
                />
                <Range
                  label="Міжлітерний інтервал"
                  value={Math.round(draft.letterSpacing * 100)}
                  min={-5}
                  max={30}
                  unit="%"
                  onChange={(v) => update('letterSpacing', v / 100)}
                />
                <Segmented
                  label="Вирівнювання"
                  value={draft.textAlign}
                  onChange={(v) => update('textAlign', v)}
                  options={[
                    { value: 'left', label: 'Ліворуч' },
                    { value: 'center', label: 'Центр' },
                    { value: 'right', label: 'Праворуч' },
                  ]}
                />
                <Segmented
                  label="Позиція"
                  value={draft.vAlign}
                  onChange={(v) => update('vAlign', v)}
                  options={[
                    { value: 'top', label: 'Вгорі' },
                    { value: 'middle', label: 'По центру' },
                    { value: 'bottom', label: 'Внизу' },
                  ]}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Колір тексту">
                    <Input
                      type="color"
                      value={draft.textColor}
                      onChange={(e) => update('textColor', e.target.value.toUpperCase())}
                      className="p-1"
                    />
                  </Field>
                  <Field label="Колір фону">
                    <Input
                      type="color"
                      value={draft.bgColor}
                      onChange={(e) => update('bgColor', e.target.value.toUpperCase())}
                      className="p-1"
                    />
                  </Field>
                </div>
                <Switch
                  checked={draft.textShadow}
                  onChange={(v) => update('textShadow', v)}
                  label="Тінь під текстом"
                />
                <Switch
                  checked={draft.uppercase}
                  onChange={(v) => update('uppercase', v)}
                  label="УСІ ВЕЛИКІ ЛІТЕРИ"
                />
                <Range
                  label="Обведення літер"
                  value={draft.textStroke}
                  min={0}
                  max={8}
                  unit=" px"
                  onChange={(v) => update('textStroke', v)}
                />
                <Range
                  label="Підкладка під текстом"
                  value={Math.round(draft.plate * 100)}
                  min={0}
                  max={90}
                  step={5}
                  unit="%"
                  onChange={(v) => update('plate', v / 100)}
                />

                <div className="border-t border-line pt-4">
                  <span className="mb-2 block text-sm font-medium text-ink-soft">
                    Розкладка тексту
                  </span>
                  <Range
                    label="Поля з боків"
                    value={draft.paddingX}
                    min={0}
                    max={400}
                    step={10}
                    unit=" px"
                    onChange={(v) => update('paddingX', v)}
                  />
                  <Range
                    label="Поля згори та знизу"
                    value={draft.paddingY}
                    min={0}
                    max={300}
                    step={10}
                    unit=" px"
                    onChange={(v) => update('paddingY', v)}
                  />
                  <Range
                    label="Ширина текстового блоку"
                    value={draft.textWidth}
                    min={30}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(v) => update('textWidth', v)}
                  />
                  <p className="mt-1.5 text-xs text-ink-mute">
                    Полотно 1920×1080. Вужчий блок при вирівнюванні ліворуч чи праворуч
                    звільняє місце для фото або логотипа.
                  </p>
                </div>

                <div className="border-t border-line pt-4">
                  <span className="mb-1.5 block text-sm font-medium text-ink-soft">Фон</span>
                  <Button onClick={() => setPickerOpen(true)} className="w-full justify-start">
                    <ImageIcon className="size-4" />
                    {draft.bgMedia ? 'Змінити фото або відео' : 'Вибрати фото або відео'}
                  </Button>
                  {draft.bgMedia && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-2 hover:text-danger"
                      onClick={() => pickBackground(null)}
                    >
                      <Trash2 className="size-4" /> Прибрати фон
                    </Button>
                  )}
                </div>
                {draft.bgMedia && (
                  <>
                    <Range
                      label="Затемнення"
                      value={Math.round(draft.bgOverlay * 100)}
                      min={0}
                      max={90}
                      step={5}
                      unit="%"
                      onChange={(v) => update('bgOverlay', v / 100)}
                    />
                    <Range
                      label="Розмиття"
                      value={draft.bgBlur}
                      min={0}
                      max={30}
                      unit=" px"
                      onChange={(v) => update('bgBlur', v)}
                    />
                    <Segmented
                      label="Розміщення фону"
                      value={draft.bgFit}
                      onChange={(v) => update('bgFit', v)}
                      options={[
                        { value: 'cover', label: 'Заповнити' },
                        { value: 'contain', label: 'Вмістити цілком' },
                      ]}
                    />
                  </>
                )}

                <div className="border-t border-line pt-4">
                  <span className="mb-2 block text-sm font-medium text-ink-soft">
                    Розбиття на слайди
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Рядків на слайд">
                      <Input
                        type="number"
                        min={1}
                        max={10}
                        value={draft.maxLines}
                        onChange={(e) => update('maxLines', Number(e.target.value) || 1)}
                      />
                    </Field>
                    <Field label="Символів у рядку">
                      <Input
                        type="number"
                        min={10}
                        max={120}
                        value={draft.maxChars}
                        onChange={(e) => update('maxChars', Number(e.target.value) || 40)}
                      />
                    </Field>
                  </div>
                  <p className="mt-1.5 text-xs text-ink-mute">
                    Застосовується до нових пісень і кнопки «Розбити заново».
                  </p>
                </div>
                <Range
                  label="Плавний перехід"
                  value={draft.transitionMs}
                  min={0}
                  max={1000}
                  step={50}
                  unit=" мс"
                  onChange={(v) => update('transitionMs', v)}
                />
              </Card>
            </fieldset>
          </div>
        )}
      </div>

      <MediaPicker open={pickerOpen} onOpenChange={setPickerOpen} onPick={pickBackground} />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Видалити тему «${draft?.name ?? ''}»?`}
        text="Пісні та сетлісти з цією темою перейдуть на тему команди."
        onConfirm={remove}
      />
    </>
  );
}
