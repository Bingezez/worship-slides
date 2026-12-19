'use client';

import { BookOpen, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  BiblePassageResponseZ,
  BibleVerseZ,
  formatPassage,
  parseReference,
  type BibleVerse,
  type Scripture,
} from '@ws/shared';
import { z } from 'zod';
import { Button, Input, Select, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useBibleTranslations } from '@/lib/queries';
import { cn } from '@/lib/utils';

type Props = {
  value: Scripture | null;
  onChange: (value: Scripture) => void;
  disabled?: boolean;
};

const PLACEHOLDER = 'Ів 3:16-18; Пс 22; 1 Кор 13:4-7';

/**
 * Елемент «Писання»: переклад + посилання. Текст підтягується одразу (прев'ю перших віршів),
 * а на слайди розбивається дека. «Знайти» — пошук вірша за словами.
 */
export function ScriptureEditor({ value, onChange, disabled }: Props) {
  const translations = useBibleTranslations();
  const installed = (translations.data ?? []).filter((t) => t.installed);
  const translation = value?.translation || installed[0]?.id || '';
  const [reference, setReference] = useState(value?.reference ?? '');
  const [preview, setPreview] = useState<{ verses: BibleVerse[]; reference: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<BibleVerse[] | null>(null);

  // Перший встановлений переклад стає значенням, щойно він відомий.
  useEffect(() => {
    if (!value?.translation && installed[0]) {
      onChange({
        translation: installed[0].id,
        reference,
        versesPerSlide: value?.versesPerSlide ?? 0,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- лише коли з'явився переклад
  }, [installed[0]?.id]);

  // Прев'ю віршів із затримкою після введення.
  useEffect(() => {
    const parsed = parseReference(reference);
    if (!reference.trim() || !translation) {
      setPreview(null);
      setError(reference.trim() ? null : null);
      return;
    }
    if (parsed.error) {
      setPreview(null);
      setError(parsed.error);
      return;
    }
    setError(null);
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      api
        .get(
          `/bible/passage?translation=${encodeURIComponent(translation)}&ref=${encodeURIComponent(reference)}`,
          BiblePassageResponseZ,
        )
        .then((res) => {
          if (cancelled) return;
          setPreview({ verses: res.verses, reference: res.reference });
        })
        .catch((err) => !cancelled && setError(errorMessage(err)))
        .finally(() => !cancelled && setLoading(false));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [reference, translation]);

  const commit = (ref: string) => {
    setReference(ref);
    onChange({ translation, reference: ref, versesPerSlide: value?.versesPerSlide ?? 0 });
  };

  async function search() {
    if (query.trim().length < 3 || !translation) return;
    setFound(null);
    try {
      const rows = await api.get(
        `/bible/search?translation=${encodeURIComponent(translation)}&q=${encodeURIComponent(query.trim())}`,
        z.array(BibleVerseZ),
      );
      setFound(rows);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (translations.data && installed.length === 0) {
    return (
      <p className="text-sm text-ink-mute">
        Жодного перекладу ще не встановлено.{' '}
        <Link href="/settings" className="text-accent hover:underline">
          Налаштування → Біблія
        </Link>{' '}
        — встановіть Огієнка чи інший переклад (один раз, далі працює без інтернету).
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={reference}
          onChange={(e) => commit(e.target.value)}
          placeholder={PLACEHOLDER}
          className={cn('h-8 min-w-56 flex-1', error && reference && 'border-danger')}
          disabled={disabled}
          aria-label="Посилання на Писання"
        />
        <Select
          value={translation}
          onChange={(e) =>
            onChange({
              translation: e.target.value,
              reference,
              versesPerSlide: value?.versesPerSlide ?? 0,
            })
          }
          className="h-8 w-48 text-xs"
          disabled={disabled}
          aria-label="Переклад"
        >
          {installed.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
        <Select
          value={String(value?.versesPerSlide ?? 0)}
          onChange={(e) =>
            onChange({ translation, reference, versesPerSlide: Number(e.target.value) })
          }
          className="h-8 w-36 text-xs"
          disabled={disabled}
          aria-label="Віршів на слайд"
        >
          <option value="0">Авто</option>
          <option value="1">1 вірш / слайд</option>
          <option value="2">2 вірші / слайд</option>
          <option value="3">3 вірші / слайд</option>
          <option value="4">4 вірші / слайд</option>
        </Select>
        {!disabled && (
          <Button size="sm" variant="ghost" onClick={() => setSearchOpen(!searchOpen)}>
            <Search className="size-4" /> Знайти
          </Button>
        )}
      </div>

      {searchOpen && (
        <div className="rounded-lg border border-line bg-bg p-2">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void search();
            }}
          >
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Слова з вірша, напр. «так полюбив Бог світ»"
              className="h-8 flex-1"
              aria-label="Пошук у Біблії"
            />
            <Button size="sm" type="submit">
              Шукати
            </Button>
          </form>
          {found && (
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-sm">
              {found.length === 0 && <li className="text-ink-mute">Нічого не знайдено.</li>}
              {found.map((v) => {
                const ref = formatPassage({
                  book: v.book,
                  chapter: v.chapter,
                  from: v.verse,
                  to: null,
                });
                return (
                  <li key={`${v.book}-${v.chapter}-${v.verse}`}>
                    <button
                      type="button"
                      className="w-full rounded px-2 py-1 text-left hover:bg-raised"
                      onClick={() => {
                        commit(ref);
                        setSearchOpen(false);
                      }}
                    >
                      <span className="font-medium text-accent">{ref}</span>{' '}
                      <span className="text-ink-soft">{v.text}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div className="flex items-start gap-2 text-sm">
        <BookOpen className="mt-0.5 size-4 shrink-0 text-ink-mute" aria-hidden />
        {loading ? (
          <Spinner className="size-4" />
        ) : error && reference ? (
          <span className="text-danger">{error}</span>
        ) : preview ? (
          <span className="min-w-0 text-ink-soft">
            <span className="font-medium text-ink">{preview.reference}</span> ·{' '}
            {preview.verses.length} {preview.verses.length === 1 ? 'вірш' : 'віршів'}:{' '}
            <span className="line-clamp-2">
              {preview.verses
                .slice(0, 2)
                .map((v) => `${v.verse} ${v.text}`)
                .join(' ')}
            </span>
          </span>
        ) : (
          <span className="text-ink-mute">Введіть посилання — текст підтягнеться сам.</span>
        )}
      </div>
    </div>
  );
}
