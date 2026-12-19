'use client';

/**
 * Акорди пісні: над кожним рядком слів — поле з акордами. Можна вписати вручну або вставити
 * текст з акордами над словами — вони самі розкладуться по рядках.
 */
import { useEffect, useState } from 'react';
import { chordKey, extractChordSheet, SongZ, type Song } from '@ws/shared';
import { Button, Dialog, ErrorNote, Spinner, Textarea } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  songId: string;
  songTitle: string;
  /** Акорди збережено; hasChords — чи лишився хоч один. */
  onSaved: (hasChords: boolean) => void;
  /** Вставлені рядки не збіглися зі словами — текст варто показати співакам як підказку. */
  onFallback?: (text: string) => void;
};

export function ChordsPasteDialog({
  open,
  onOpenChange,
  songId,
  songTitle,
  onSaved,
  onFallback,
}: Props) {
  const [song, setSong] = useState<Song | null>(null);
  /** ключ рядка → акорди */
  const [chords, setChords] = useState<Record<string, string>>({});
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSong(null);
    setError(null);
    setText('');
    api
      .get(`/songs/${songId}`, SongZ)
      .then((loaded) => {
        setSong(loaded);
        setChords(loaded.chords ?? {});
      })
      .catch((err) => setError(errorMessage(err)));
  }, [open, songId]);

  const lines = song ? song.sections.flatMap((s) => s.lines).filter((l) => l.trim()) : [];
  const unique = [...new Set(lines.map(chordKey))];
  const filled = unique.filter((key) => chords[key]?.trim()).length;
  const pasted = Object.keys(extractChordSheet(text)).length;

  /** Вставлений текст → поля над рядками. */
  function spread() {
    const sheet = extractChordSheet(text);
    const matched = unique.filter((key) => sheet[key]);
    if (matched.length === 0) {
      if (!onFallback)
        return setError(
          'Рядки з акордами не збіглися зі словами цієї пісні. Впишіть акорди вручну.',
        );
      onFallback(text.trim());
      toast.info(
        'Рядки з акордами не збіглися зі словами пісні, тому текст збережено як підказку для співаків.',
      );
      onOpenChange(false);
      return;
    }
    setChords((current) => ({
      ...current,
      ...Object.fromEntries(matched.map((k) => [k, sheet[k]!])),
    }));
    setText('');
    toast.success(
      `Розкладено акорди: ${matched.length} з ${unique.length} рядків. Перевірте й збережіть.`,
    );
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const kept = Object.fromEntries(
        unique.flatMap((key) => (chords[key]?.trim() ? [[key, chords[key]!.trim()]] : [])),
      );
      const count = Object.keys(kept).length;
      await api.patch(`/songs/${songId}`, { chords: count > 0 ? kept : null });
      onSaved(count > 0);
      toast.success(`Акорди збережено: ${count} з ${unique.length} рядків пісні.`);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Акорди: ${songTitle}`}
      description="Впишіть акорди над рядками або вставте текст з акордами — вони розкладуться самі. Співаки бачать їх жовтим над словами."
      wide
    >
      {error && <ErrorNote>{error}</ErrorNote>}
      {!song ? (
        !error && (
          <div className="flex justify-center p-8">
            <Spinner />
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-line p-3">
            <Textarea
              value={text}
              rows={text ? 8 : 2}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                'Вставте сюди текст з акордами над словами:\nAm        F\nПерший рядок пісні'
              }
              className="font-mono"
              aria-label="Текст з акордами"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-ink-mute">
                {text.trim() ? `Знайдено рядків з акордами: ${pasted}` : 'Необов’язково.'}
              </span>
              <Button size="sm" disabled={pasted === 0} onClick={spread}>
                Розкласти по рядках
              </Button>
            </div>
          </div>

          <div className="max-h-[45vh] space-y-3 overflow-y-auto pr-1">
            {song.sections.map((section) => (
              <section key={section.id} aria-label={section.label}>
                <h3 className="mb-1 text-xs font-semibold tracking-wide text-ink-mute uppercase">
                  {section.label}
                </h3>
                {section.lines
                  .filter((l) => l.trim())
                  .map((line, i) => {
                    const key = chordKey(line);
                    return (
                      <div key={`${section.id}-${i}`} className="mb-1.5">
                        <input
                          value={chords[key] ?? ''}
                          maxLength={200}
                          onChange={(e) => setChords((c) => ({ ...c, [key]: e.target.value }))}
                          placeholder="акорди"
                          className="h-7 w-full rounded border border-transparent bg-transparent px-1 font-mono text-sm text-accent placeholder:text-ink-mute/40 hover:border-line focus:border-accent focus:outline-none"
                          aria-label={`Акорди: ${line}`}
                        />
                        <div className="px-1 text-sm">{line}</div>
                      </div>
                    );
                  })}
              </section>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-ink-mute">
              З акордами {filled} з {unique.length} рядків
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Скасувати
              </Button>
              <Button variant="primary" loading={busy} onClick={save}>
                Зберегти акорди
              </Button>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
