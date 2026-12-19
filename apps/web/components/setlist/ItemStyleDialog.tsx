'use client';

import { Image as ImageIcon, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  applyItemStyle,
  type LiveSlide,
  type Media,
  type Theme,
  type ThemeOverride,
} from '@ws/shared';
import { MediaPicker } from '@/components/media/MediaPicker';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import { Button, Dialog, Field, Input, Select, Switch } from '@/components/ui';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Тема, поверх якої діє стиль (тема елемента / пісні / команди). */
  baseTheme: Theme;
  value: ThemeOverride | null;
  onChange: (style: ThemeOverride | null) => void;
  /** Зразок тексту для прев'ю. */
  sampleLines: string[];
  title: string;
};

type Picked = { media: Media | null; cleared: boolean };

/**
 * Стиль окремого елемента служіння поверх теми: свій фон, розмір і позиція тексту, підкладка,
 * затемнення. Задані поля перекривають тему; решта береться з неї. «Скинути» повертає тему.
 */
export function ItemStyleDialog({
  open,
  onOpenChange,
  baseTheme,
  value,
  onChange,
  sampleLines,
  title,
}: Props) {
  const style = value ?? {};
  const [pickerOpen, setPickerOpen] = useState(false);
  // Прев'ю показує вибране медіа, доки сервер не повернув посилання.
  const [picked, setPicked] = useState<Picked | null>(null);

  const set = <K extends keyof ThemeOverride>(key: K, v: ThemeOverride[K] | undefined) => {
    const next: ThemeOverride = { ...style };
    if (v === undefined) delete next[key];
    else next[key] = v;
    onChange(Object.keys(next).length > 0 ? next : null);
  };

  const previewMedia =
    picked?.cleared || style.bgMediaId === null
      ? null
      : picked?.media
        ? {
            id: picked.media.id,
            type: picked.media.type,
            url: picked.media.url,
            thumbUrl: picked.media.thumbUrl,
          }
        : style.bgMediaId
          ? undefined // вибрано раніше — прев'ю покаже фон теми, доки сторінку не перезавантажать
          : undefined;
  const preview = applyItemStyle(baseTheme, {
    ...style,
    ...(previewMedia !== undefined ? { bgMedia: previewMedia } : {}),
  });
  const slide: LiveSlide = { kind: 'text', lines: sampleLines };
  const has = (key: keyof ThemeOverride) => style[key] !== undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={`Стиль: ${title}`} wide>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <SlideRenderer mode="preview" slide={slide} theme={preview} />
          <p className="mt-2 text-xs text-ink-mute">
            Тема «{baseTheme.name}» + зміни для цього елемента. Незмінені параметри беруться з теми.
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <span className="mb-1.5 block text-sm font-medium text-ink-soft">Фон</span>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setPickerOpen(true)}>
                <ImageIcon className="size-4" />{' '}
                {has('bgMediaId') && style.bgMediaId ? 'Змінити' : 'Свій фон'}
              </Button>
              {style.bgMediaId !== null && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setPicked({ media: null, cleared: true });
                    set('bgMediaId', null);
                  }}
                  title="Без фото/відео, лише колір"
                >
                  <Trash2 className="size-4" /> Без фону
                </Button>
              )}
              {has('bgMediaId') && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setPicked(null);
                    set('bgMediaId', undefined);
                  }}
                >
                  Як у темі
                </Button>
              )}
            </div>
          </div>

          <Field label={`Розмір тексту${has('fontSize') ? '' : ' (як у темі)'}`}>
            <Input
              type="range"
              min={36}
              max={140}
              step={2}
              value={style.fontSize ?? baseTheme.fontSize}
              onChange={(e) => set('fontSize', Number(e.target.value))}
              aria-label="Розмір тексту"
            />
          </Field>
          <Field label="Вирівнювання">
            <Select
              value={style.textAlign ?? ''}
              onChange={(e) =>
                set('textAlign', (e.target.value || undefined) as ThemeOverride['textAlign'])
              }
            >
              <option value="">Як у темі</option>
              <option value="left">Ліворуч</option>
              <option value="center">Центр</option>
              <option value="right">Праворуч</option>
            </Select>
          </Field>
          <Field label="Позиція">
            <Select
              value={style.vAlign ?? ''}
              onChange={(e) =>
                set('vAlign', (e.target.value || undefined) as ThemeOverride['vAlign'])
              }
            >
              <option value="">Як у темі</option>
              <option value="top">Вгорі</option>
              <option value="middle">По центру</option>
              <option value="bottom">Внизу</option>
            </Select>
          </Field>
          <Field label={`Затемнення фону${has('bgOverlay') ? '' : ' (як у темі)'}`}>
            <Input
              type="range"
              min={0}
              max={90}
              step={5}
              value={Math.round((style.bgOverlay ?? baseTheme.bgOverlay) * 100)}
              onChange={(e) => set('bgOverlay', Number(e.target.value) / 100)}
              aria-label="Затемнення фону"
            />
          </Field>
          <Field label={`Підкладка під текстом${has('plate') ? '' : ' (як у темі)'}`}>
            <Input
              type="range"
              min={0}
              max={90}
              step={5}
              value={Math.round((style.plate ?? baseTheme.plate) * 100)}
              onChange={(e) => set('plate', Number(e.target.value) / 100)}
              aria-label="Підкладка під текстом"
            />
          </Field>
          <Switch
            checked={style.uppercase ?? baseTheme.uppercase}
            onChange={(v) => set('uppercase', v)}
            label="УСІ ВЕЛИКІ ЛІТЕРИ"
          />
          <div className="flex items-center gap-2 border-t border-line pt-3">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPicked(null);
                onChange(null);
              }}
              disabled={!value}
            >
              <RotateCcw className="size-4" /> Скинути до теми
            </Button>
            <div className="flex-1" />
            <Button size="sm" variant="primary" onClick={() => onOpenChange(false)}>
              Готово
            </Button>
          </div>
        </div>
      </div>

      <MediaPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        title="Фон для цього елемента"
        clearLabel="Скасувати"
        onPick={(media) => {
          if (!media) return;
          setPicked({ media, cleared: false });
          set('bgMediaId', media.id);
        }}
      />
    </Dialog>
  );
}
