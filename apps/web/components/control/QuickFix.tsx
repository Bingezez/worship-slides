'use client';

import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SongZ, type LiveItem, type Song } from '@ws/shared';
import { slidesToText, textToSlides } from '@ws/slide-engine';
import { Button, Dialog, ErrorNote, Field, Input, PageLoading, Textarea } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

type Props = {
  item: LiveItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Викликається перед збереженням — пульт запам'ятовує, де був, щоб повернутись туди ж. */
  onBeforeSave?: () => void;
};

/**
 * Швидке виправлення слів під час показу: секції пісні як текст (порожній рядок = межа слайда).
 * Після «Зберегти» сервер перебудовує деку, екран оновлюється на місці, показ триває.
 */
export function QuickFix({ item, open, onOpenChange, onBeforeSave }: Props) {
  const songId = item?.songId ?? null;
  const [song, setSong] = useState<Song | null>(null);
  const [title, setTitle] = useState('');
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !songId) return;
    let cancelled = false;
    setSong(null);
    setError(null);
    api
      .get(`/songs/${songId}`, SongZ)
      .then((loaded) => {
        if (cancelled) return;
        setSong(loaded);
        setTitle(loaded.title);
        setTexts(Object.fromEntries(loaded.sections.map((s) => [s.code, slidesToText(s.slides)])));
      })
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [open, songId]);

  async function save() {
    if (!song) return;
    setBusy(true);
    try {
      // Надсилаємо лише рядки (порожній рядок — межа строфи): слайди сервер розіб'є за темою,
      // а довгу строфу — на кілька слайдів.
      const sections = song.sections.map((s) => {
        const stanzas = textToSlides(texts[s.code] ?? '');
        return {
          code: s.code,
          type: s.type,
          label: s.label,
          lines: stanzas.flatMap((stanza, i) => (i ? ['', ...stanza] : stanza)),
        };
      });
      if (sections.some((s) => s.lines.length === 0)) {
        throw new Error('Секція не може бути порожньою — видаліть її в редакторі пісні.');
      }
      onBeforeSave?.();
      await api.patch(`/songs/${song.id}`, { title: title.trim() || song.title, sections });
      toast.success('Збережено — екран оновлено, показ триває');
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Виправити текст">
      {!songId ? (
        <p className="text-sm text-ink-mute">Виправляти можна лише пісні з бібліотеки.</p>
      ) : error && !song ? (
        <ErrorNote>{error}</ErrorNote>
      ) : !song ? (
        <PageLoading />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Назва">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
            {song.sections.map((s) => (
              <Field key={s.code} label={s.label}>
                <Textarea
                  value={texts[s.code] ?? ''}
                  onChange={(e) => setTexts((t) => ({ ...t, [s.code]: e.target.value }))}
                  rows={Math.min(8, Math.max(2, (texts[s.code] ?? '').split('\n').length))}
                  className="font-mono text-sm"
                  aria-label={`Текст: ${s.label}`}
                />
              </Field>
            ))}
          </div>
          <p className="text-xs text-ink-mute">
            Порожній рядок — межа строфи (слайда); довгі строфи діляться за темою. Секції,
            порядок і тему можна змінити в редакторі пісні.
          </p>
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className="flex items-center gap-2">
            <a
              href={`/songs/${song.id}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 text-sm text-accent hover:underline"
            >
              <ExternalLink className="size-4" /> Відкрити в редакторі
            </a>
            <div className="flex-1" />
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Скасувати
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Зберегти
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
