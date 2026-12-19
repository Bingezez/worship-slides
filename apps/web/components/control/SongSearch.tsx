'use client';

import { Music, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SetlistZ, type LiveDeck } from '@ws/shared';
import { Dialog, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useSongs } from '@/lib/queries';
import { looksLikeUrl, quickImport } from '@/lib/quick-import';
import { toast } from '@/lib/toast';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deck: LiveDeck;
  /** Чи може користувач додавати пісні в сетліст (ADMIN / EDITOR). */
  canAdd: boolean;
  onSelect: (itemId: string) => void;
};

/** Швидкий пошук пісні (Ctrl+K): у сетлісті — перейти, у бібліотеці — додати в кінець. */
export function SongSearch({ open, onOpenChange, deck, canAdd, onSelect }: Props) {
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const library = useSongs({ q, tag: '', page: 1 });

  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 200);
    return () => clearTimeout(timer);
  }, [input]);
  useEffect(() => {
    if (open) setInput('');
  }, [open]);

  const needle = input.trim().toLowerCase();
  const inSetlist = deck.items.filter(
    (item) => !needle || item.title.toLowerCase().includes(needle),
  );

  /** Вставили посилання — імпортуємо пісню й одразу додаємо до сетліста. */
  async function addByUrl() {
    setAdding('url');
    try {
      const song = await quickImport(input.trim());
      await add(song.songId);
      if (song.warnings.length > 0)
        toast.info(`«${song.title}» додано. Перевірте розмітку пізніше.`);
    } catch (err) {
      toast.error(errorMessage(err));
      setAdding(null);
    }
  }

  async function add(songId: string) {
    setAdding(songId);
    try {
      const setlist = await api.get(`/setlists/${deck.setlistId}`, SetlistZ);
      const items = [
        ...setlist.items.map((i) => ({
          id: i.id,
          type: i.type,
          songId: i.songId,
          themeId: i.themeId,
          orderOverride: i.orderOverride,
          title: i.title,
          text: i.text,
        })),
        { type: 'SONG' as const, songId },
      ];
      const saved = await api.put(`/setlists/${deck.setlistId}/items`, { items }, SetlistZ);
      const added = saved.items.at(-1);
      if (added) onSelect(added.id);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAdding(null);
    }
  }

  const row = 'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-raised';
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Пошук пісні">
      <div className="relative mb-3">
        <Search
          className="pointer-events-none absolute top-3 left-3 size-4 text-ink-mute"
          aria-hidden
        />
        <input
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Назва або слова пісні"
          className="h-10 w-full rounded-lg border border-line bg-bg pr-3 pl-9 text-sm focus:border-accent focus:outline-none"
          aria-label="Пошук пісні"
        />
      </div>

      <div className="max-h-[50vh] space-y-3 overflow-y-auto">
        {canAdd && looksLikeUrl(input) && (
          <button
            type="button"
            className={`${row} border border-dashed border-accent/50`}
            disabled={adding !== null}
            onClick={addByUrl}
          >
            {adding === 'url' ? (
              <Spinner className="size-4" />
            ) : (
              <Plus className="size-4 shrink-0 text-accent" aria-hidden />
            )}
            <span className="min-w-0 flex-1">
              <span className="block">Імпортувати за посиланням і додати до сетліста</span>
              <span className="block truncate text-xs text-ink-mute">{input.trim()}</span>
            </span>
          </button>
        )}
        {inSetlist.length > 0 && (
          <div>
            <div className="mb-1 px-1 text-xs font-semibold tracking-wider text-ink-mute uppercase">
              У сетлісті
            </div>
            {inSetlist.map((item) => (
              <button
                key={item.id}
                type="button"
                className={row}
                onClick={() => {
                  onSelect(item.id);
                  onOpenChange(false);
                }}
              >
                <Music className="size-4 shrink-0 text-ink-mute" aria-hidden />
                <span className="truncate">{item.title}</span>
              </button>
            ))}
          </div>
        )}

        {canAdd && needle && (
          <div>
            <div className="mb-1 px-1 text-xs font-semibold tracking-wider text-ink-mute uppercase">
              Бібліотека — додати в сетліст
            </div>
            {!library.data ? (
              <div className="flex justify-center p-3">
                <Spinner />
              </div>
            ) : library.data.items.length === 0 ? (
              <p className="px-3 py-2 text-sm text-ink-mute">Нічого не знайдено</p>
            ) : (
              library.data.items.map((song) => (
                <button
                  key={song.id}
                  type="button"
                  className={row}
                  disabled={adding !== null}
                  onClick={() => add(song.id)}
                >
                  {adding === song.id ? (
                    <Spinner className="size-4" />
                  ) : (
                    <Plus className="size-4 shrink-0 text-accent" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{song.title}</span>
                    <span className="block truncate text-xs text-ink-mute">
                      {song.author ?? song.firstLine ?? ''}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        )}
        {inSetlist.length === 0 && !(canAdd && needle) && (
          <p className="px-3 py-2 text-sm text-ink-mute">Нічого не знайдено</p>
        )}
      </div>
    </Dialog>
  );
}
