'use client';

import { Dices, Save } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { SLIDE_HEIGHT, SLIDE_WIDTH, THEME_FONTS, type Media } from '@ws/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Dialog, Field, Input, Select, Switch } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { keys } from '@/lib/queries';
import { toast } from '@/lib/toast';
import { uploadMedia } from '@/lib/upload';
import { cn } from '@/lib/utils';

/** Процедурні стилі фонів. Малюються на canvas 1920×1080 без зовнішніх сервісів. */
export const GENERATOR_STYLES = [
  ['gradient', 'Градієнт'],
  ['bokeh', 'Боке'],
  ['stars', 'Зоряне небо'],
  ['aurora', 'Сяйво'],
  ['poly', 'Полігони'],
  ['rays', 'Промені'],
  ['qr', 'QR-код'],
] as const;
export type GeneratorStyle = (typeof GENERATOR_STYLES)[number][0];

export const PALETTES: Array<{ name: string; colors: [string, string, string] }> = [
  { name: 'Опівніч', colors: ['#0b1026', '#1e3a8a', '#38bdf8'] },
  { name: 'Захід', colors: ['#2a0a3d', '#be185d', '#f97316'] },
  { name: 'Ліс', colors: ['#03200f', '#15803d', '#a3e635'] },
  { name: 'Золото', colors: ['#1c1917', '#78350f', '#fbbf24'] },
  { name: 'Океан', colors: ['#031f33', '#0e7490', '#67e8f9'] },
  { name: 'Графіт', colors: ['#0f1115', '#374151', '#9ca3af'] },
  { name: 'Вино', colors: ['#1a0509', '#7f1d1d', '#fb7185'] },
  { name: 'Лаванда', colors: ['#120f2a', '#6d28d9', '#c4b5fd'] },
];

export type GeneratorOptions = {
  style: GeneratorStyle;
  colors: [string, string, string];
  seed: number;
  grain: boolean;
  vignette: boolean;
  title: string;
  subtitle: string;
  font: string;
  textColor: string;
  qrText: string;
  qrCaption: string;
};

/** Детермінований генератор випадкових чисел: один seed — та сама картинка. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hexToRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgba = (hex: string, a: number) => {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
};
const mix = (a: string, b: string, t: number): string => {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const c = (x: number, y: number) =>
    Math.round(x + (y - x) * t)
      .toString(16)
      .padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
};

const W = SLIDE_WIDTH;
const H = SLIDE_HEIGHT;

function baseGradient(
  ctx: CanvasRenderingContext2D,
  [c1, c2]: [string, string, string],
  angle: number,
) {
  const cx = W / 2;
  const cy = H / 2;
  const r = Math.max(W, H);
  const g = ctx.createLinearGradient(
    cx - Math.cos(angle) * r,
    cy - Math.sin(angle) * r,
    cx + Math.cos(angle) * r,
    cy + Math.sin(angle) * r,
  );
  g.addColorStop(0, c1);
  g.addColorStop(1, c2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function blob(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  a: number,
) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(color, a));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function drawGradient(ctx: CanvasRenderingContext2D, o: GeneratorOptions, rnd: () => number) {
  baseGradient(ctx, o.colors, rnd() * Math.PI);
  // «mesh»: кілька м'яких плям третього кольору
  for (let i = 0; i < 4; i++) {
    blob(ctx, rnd() * W, rnd() * H, 500 + rnd() * 500, i % 2 ? o.colors[2] : o.colors[1], 0.55);
  }
}

function drawBokeh(ctx: CanvasRenderingContext2D, o: GeneratorOptions, rnd: () => number) {
  baseGradient(ctx, [o.colors[0], mix(o.colors[0], o.colors[1], 0.5), o.colors[2]], Math.PI / 3);
  const count = 45 + Math.floor(rnd() * 30);
  for (let i = 0; i < count; i++) {
    const r = 20 + rnd() * 140;
    const x = rnd() * W;
    const y = rnd() * H;
    const color = rnd() > 0.5 ? o.colors[2] : o.colors[1];
    const a = 0.08 + rnd() * 0.25;
    const g = ctx.createRadialGradient(x, y, r * 0.6, x, y, r);
    g.addColorStop(0, rgba(color, a));
    g.addColorStop(0.85, rgba(color, a * 0.8));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawStars(ctx: CanvasRenderingContext2D, o: GeneratorOptions, rnd: () => number) {
  baseGradient(ctx, [o.colors[0], mix(o.colors[0], o.colors[1], 0.6), o.colors[2]], Math.PI / 2);
  blob(ctx, rnd() * W, rnd() * H * 0.6, 700, o.colors[1], 0.5); // туманність
  blob(ctx, rnd() * W, rnd() * H, 500, o.colors[2], 0.18);
  for (let i = 0; i < 500; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = rnd() < 0.9 ? 0.6 + rnd() * 1.4 : 2 + rnd() * 2.5;
    ctx.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.65})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (r > 2.5) blob(ctx, x, y, r * 8, '#ffffff', 0.35);
  }
}

function drawAurora(ctx: CanvasRenderingContext2D, o: GeneratorOptions, rnd: () => number) {
  baseGradient(ctx, [o.colors[0], mix(o.colors[0], '#000000', 0.3), o.colors[2]], Math.PI / 2);
  ctx.save();
  ctx.filter = 'blur(40px)';
  for (let band = 0; band < 5; band++) {
    const color = band % 2 ? o.colors[1] : o.colors[2];
    const baseY = H * (0.25 + rnd() * 0.5);
    const amp = 80 + rnd() * 160;
    const freq = 0.0015 + rnd() * 0.002;
    const phase = rnd() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 20) {
      ctx.lineTo(
        x,
        baseY + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 2.3) * amp * 0.3,
      );
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, baseY - amp, 0, baseY + amp * 2);
    g.addColorStop(0, rgba(color, 0.55));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.restore();
}

function drawPoly(ctx: CanvasRenderingContext2D, o: GeneratorOptions, rnd: () => number) {
  baseGradient(ctx, o.colors, rnd() * Math.PI);
  const cols = 12;
  const rows = 7;
  const cw = W / cols;
  const ch = H / rows;
  const pts: Array<Array<[number, number]>> = [];
  for (let j = 0; j <= rows; j++) {
    const row: Array<[number, number]> = [];
    for (let i = 0; i <= cols; i++) {
      const jx = i === 0 || i === cols ? 0 : (rnd() - 0.5) * cw * 0.8;
      const jy = j === 0 || j === rows ? 0 : (rnd() - 0.5) * ch * 0.8;
      row.push([i * cw + jx, j * ch + jy]);
    }
    pts.push(row);
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const tri = (a: [number, number], b: [number, number], c: [number, number]) => {
        const t = (a[0] + b[0] + c[0]) / 3 / W;
        const u = (a[1] + b[1] + c[1]) / 3 / H;
        const color = mix(mix(o.colors[0], o.colors[1], t), o.colors[2], u * 0.6);
        const shade = 0.75 + rnd() * 0.35;
        const [r, g, bl] = hexToRgb(color);
        ctx.fillStyle = `rgb(${Math.min(255, r * shade)},${Math.min(255, g * shade)},${Math.min(255, bl * shade)})`;
        ctx.strokeStyle = ctx.fillStyle;
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        ctx.lineTo(...c);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      };
      const p = pts[j]![i]!;
      const q = pts[j]![i + 1]!;
      const r = pts[j + 1]![i]!;
      const s = pts[j + 1]![i + 1]!;
      if (rnd() > 0.5) {
        tri(p, q, r);
        tri(q, s, r);
      } else {
        tri(p, q, s);
        tri(p, s, r);
      }
    }
  }
}

function drawRays(ctx: CanvasRenderingContext2D, o: GeneratorOptions, rnd: () => number) {
  baseGradient(ctx, [o.colors[0], o.colors[1], o.colors[2]], Math.PI / 2);
  const cx = W * (0.3 + rnd() * 0.4);
  const cy = H * (0.1 + rnd() * 0.3);
  const rays = 24 + Math.floor(rnd() * 20);
  for (let i = 0; i < rays; i++) {
    const a1 = (i / rays) * Math.PI * 2 + rnd() * 0.05;
    const a2 = a1 + (Math.PI * 2) / rays / (1.6 + rnd());
    const len = Math.max(W, H) * 1.6;
    ctx.fillStyle = rgba(o.colors[2], 0.05 + rnd() * 0.12);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a1) * len, cy + Math.sin(a1) * len);
    ctx.lineTo(cx + Math.cos(a2) * len, cy + Math.sin(a2) * len);
    ctx.closePath();
    ctx.fill();
  }
  blob(ctx, cx, cy, 600, o.colors[2], 0.7);
}

function grain(ctx: CanvasRenderingContext2D, rnd: () => number) {
  const tile = document.createElement('canvas');
  tile.width = 256;
  tile.height = 256;
  const tctx = tile.getContext('2d')!;
  const img = tctx.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(rnd() * 255);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 26;
  }
  tctx.putImageData(img, 0, 0);
  ctx.fillStyle = ctx.createPattern(tile, 'repeat')!;
  ctx.fillRect(0, 0, W, H);
}

function vignette(ctx: CanvasRenderingContext2D) {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.7);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function caption(
  ctx: CanvasRenderingContext2D,
  o: GeneratorOptions,
  text: string,
  y: number,
  size: number,
  weight: number,
) {
  if (!text.trim()) return;
  ctx.save();
  ctx.font = `${weight} ${size}px '${o.font} Variable', '${o.font}', sans-serif`;
  ctx.fillStyle = o.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,.7)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 4;
  ctx.fillText(text.trim(), W / 2, y, W - 240);
  ctx.restore();
}

/** Малює заставку за параметрами. Експортовано для тестів. */
export async function renderBackground(
  canvas: HTMLCanvasElement,
  o: GeneratorOptions,
): Promise<void> {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const rnd = rng(o.seed);
  ctx.filter = 'none';
  switch (o.style) {
    case 'gradient':
      drawGradient(ctx, o, rnd);
      break;
    case 'bokeh':
      drawBokeh(ctx, o, rnd);
      break;
    case 'stars':
      drawStars(ctx, o, rnd);
      break;
    case 'aurora':
      drawAurora(ctx, o, rnd);
      break;
    case 'poly':
      drawPoly(ctx, o, rnd);
      break;
    case 'rays':
      drawRays(ctx, o, rnd);
      break;
    case 'qr':
      drawGradient(ctx, o, rnd);
      break;
  }
  if (o.grain) grain(ctx, rnd);
  if (o.vignette) vignette(ctx);

  if (o.style === 'qr') {
    const size = 620;
    const x = (W - size) / 2;
    const y = o.qrCaption.trim() ? 110 : (H - size) / 2;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(x - 36, y - 36, size + 72, size + 72, 40);
    ctx.fill();
    if (o.qrText.trim()) {
      const qr = document.createElement('canvas');
      await QRCode.toCanvas(qr, o.qrText.trim(), {
        width: size,
        margin: 0,
        errorCorrectionLevel: 'M',
        color: { dark: '#111111', light: '#ffffff' },
      });
      ctx.drawImage(qr, x, y, size, size);
    }
    caption(ctx, o, o.qrCaption, y + size + 36 + (H - y - size - 36) / 2, 72, 700);
    return;
  }

  const hasSubtitle = Boolean(o.subtitle.trim());
  caption(ctx, o, o.title, hasSubtitle ? H / 2 - 50 : H / 2, 136, 800);
  caption(ctx, o, o.subtitle, H / 2 + 90, 60, 500);
}

const DEFAULTS: GeneratorOptions = {
  style: 'bokeh',
  colors: PALETTES[0]!.colors,
  seed: 1,
  grain: true,
  vignette: true,
  title: '',
  subtitle: '',
  font: THEME_FONTS[0],
  textColor: '#FFFFFF',
  qrText: '',
  qrCaption: '',
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Збережений фон (уже в бібліотеці). */
  onSaved?: (media: Media) => void;
  initial?: Partial<GeneratorOptions>;
};

/**
 * Генератор заставок: процедурний фон (боке, зорі, сяйво, градієнт, полігони, промені) або
 * QR-слайд, за бажанням із написом. Результат — PNG 1920×1080 у бібліотеці «Фони», який можна
 * ставити фоном теми, статичним стартовим слайдом чи сторінкою презентації.
 */
export function BackgroundGenerator({ open, onOpenChange, onSaved, initial }: Props) {
  const [o, setO] = useState<GeneratorOptions>(() => ({
    ...DEFAULTS,
    seed: Math.floor(Math.random() * 1e6),
    ...initial,
  }));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [rendering, setRendering] = useState(false);
  const set = <K extends keyof GeneratorOptions>(key: K, value: GeneratorOptions[K]) =>
    setO((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    setRendering(true);
    const frame = requestAnimationFrame(() => {
      void renderBackground(canvas, o).finally(() => !cancelled && setRendering(false));
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [o, open]);

  async function save() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return toast.error('Не вдалося зберегти зображення');
    const label = GENERATOR_STYLES.find(([id]) => id === o.style)?.[1] ?? o.style;
    const caption = o.style === 'qr' ? o.qrCaption : o.title;
    const name = `${caption.trim() || label} — ${o.seed}.png`;
    setSaving(true);
    try {
      const media = await uploadMedia(new File([blob], name, { type: 'image/png' }));
      await queryClient.invalidateQueries({ queryKey: keys.media });
      toast.success('Збережено у «Фони»');
      onSaved?.(media);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const paletteIndex = PALETTES.findIndex((p) => p.colors.join() === o.colors.join());

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Згенерувати заставку" wide>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div>
          <div className="relative aspect-video overflow-hidden rounded-lg border border-line bg-black">
            <canvas ref={canvasRef} className="size-full" aria-label="Прев'ю заставки" />
            {rendering && (
              <span className="absolute right-2 bottom-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">
                малюю…
              </span>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button onClick={() => set('seed', Math.floor(Math.random() * 1e6))}>
              <Dices className="size-4" /> Ще варіант
            </Button>
            <div className="flex-1" />
            <Button variant="primary" onClick={save} loading={saving}>
              <Save className="size-4" /> Зберегти у «Фони»
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <Field label="Стиль">
            <Select
              value={o.style}
              onChange={(e) => set('style', e.target.value as GeneratorStyle)}
              aria-label="Стиль заставки"
            >
              {GENERATOR_STYLES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <div>
            <span className="mb-1.5 block text-sm font-medium text-ink-soft">Палітра</span>
            <div className="flex flex-wrap gap-1.5">
              {PALETTES.map((p, i) => (
                <button
                  key={p.name}
                  type="button"
                  title={p.name}
                  aria-label={`Палітра ${p.name}`}
                  aria-pressed={i === paletteIndex}
                  onClick={() => set('colors', p.colors)}
                  className={cn(
                    'size-8 rounded-md border-2',
                    i === paletteIndex ? 'border-accent' : 'border-transparent',
                  )}
                  style={{
                    background: `linear-gradient(135deg, ${p.colors[0]}, ${p.colors[1]} 55%, ${p.colors[2]})`,
                  }}
                />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {o.colors.map((c, i) => (
                <Input
                  key={i}
                  type="color"
                  value={c}
                  aria-label={`Колір ${i + 1}`}
                  onChange={(e) => {
                    const next = [...o.colors] as [string, string, string];
                    next[i] = e.target.value.toUpperCase();
                    set('colors', next);
                  }}
                  className="h-9 p-1"
                />
              ))}
            </div>
          </div>
          <Switch checked={o.grain} onChange={(v) => set('grain', v)} label="Зернистість" />
          <Switch checked={o.vignette} onChange={(v) => set('vignette', v)} label="Віньєтка" />

          {o.style === 'qr' ? (
            <>
              <Field label="Посилання або текст для QR">
                <Input
                  value={o.qrText}
                  onChange={(e) => set('qrText', e.target.value)}
                  placeholder="https://… або номер картки"
                />
              </Field>
              <Field label="Підпис">
                <Input
                  value={o.qrCaption}
                  onChange={(e) => set('qrCaption', e.target.value)}
                  placeholder="Пожертви на служіння"
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="Напис (необов'язково)">
                <Input
                  value={o.title}
                  onChange={(e) => set('title', e.target.value)}
                  placeholder="Ласкаво просимо!"
                />
              </Field>
              <Field label="Підзаголовок">
                <Input
                  value={o.subtitle}
                  onChange={(e) => set('subtitle', e.target.value)}
                  placeholder="Недільне служіння · 10:00"
                />
              </Field>
            </>
          )}
          <div className="grid grid-cols-[1fr_3rem] gap-2">
            <Field label="Шрифт напису">
              <Select value={o.font} onChange={(e) => set('font', e.target.value)}>
                {THEME_FONTS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Колір">
              <Input
                type="color"
                value={o.textColor}
                onChange={(e) => set('textColor', e.target.value.toUpperCase())}
                className="h-10 p-1"
                aria-label="Колір напису"
              />
            </Field>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
