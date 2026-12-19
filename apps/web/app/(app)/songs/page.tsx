'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Music, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { SongListItem } from '@ws/shared';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorNote,
  Input,
  PageHeader,
  PageLoading,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { canEdit } from '@/lib/auth';
import { keys, useMe, useSongs } from '@/lib/queries';
import { toast } from '@/lib/toast';
import { cn, formatDate, plural } from '@/lib/utils';

export default function SongsPage() {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const editable = canEdit(me?.role);
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [page, setPage] = useState(1);
  const [toDelete, setToDelete] = useState<SongListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Пошук запускається через 250 мс після останнього натискання клавіші.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(input.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [input]);

  const songs = useSongs({ q, tag, page });
  const data = songs.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = Boolean(q || tag);

  async function remove() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api.del(`/songs/${toDelete.id}`);
      await queryClient.invalidateQueries({ queryKey: keys.songsAll });
      toast.success(`«${toDelete.title}» видалено`);
      setToDelete(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Пісні"
        subtitle={data ? plural(data.total, 'пісня', 'пісні', 'пісень') : undefined}
        actions={
          editable && (
            <>
              <Link href="/songs/new">
                <Button>Створити вручну</Button>
              </Link>
              <Link href="/songs/import">
                <Button variant="primary">
                  <Plus className="size-4" /> Додати пісню
                </Button>
              </Link>
            </>
          )
        }
      />

      <div className="relative mb-3">
        <Search
          className="pointer-events-none absolute top-3 left-3 size-4 text-ink-mute"
          aria-hidden
        />
        <Input
          type="search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Пошук за назвою або словами пісні"
          className="pl-9"
          aria-label="Пошук пісень"
        />
      </div>

      {data && data.tags.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Фільтр за тегом">
          {data.tags.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tag === t}
              onClick={() => {
                setTag(tag === t ? '' : t);
                setPage(1);
              }}
              className={cn(
                'rounded-full border px-3 py-1 text-xs transition-colors',
                tag === t
                  ? 'border-accent bg-accent/15 text-accent'
                  : 'border-line text-ink-mute hover:border-line-strong hover:text-ink',
              )}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      {songs.error ? (
        <ErrorNote>{errorMessage(songs.error)}</ErrorNote>
      ) : !data ? (
        <PageLoading />
      ) : data.items.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={<Search />}
            title="Нічого не знайдено"
            text="Спробуйте інші слова або зніміть фільтр."
          />
        ) : (
          <EmptyState
            icon={<Music />}
            title="Бібліотека порожня"
            text="Додайте першу пісню: за посиланням, вставленим текстом або з файлу."
            action={
              editable && (
                <Link href="/songs/import">
                  <Button variant="primary">
                    <Plus className="size-4" /> Додати пісню
                  </Button>
                </Link>
              )
            }
          />
        )
      ) : (
        <Card className={cn('divide-y divide-line', songs.isPlaceholderData && 'opacity-60')}>
          {data.items.map((song) => (
            <div key={song.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/songs/${song.id}/edit`}
                    className="truncate font-medium hover:text-accent"
                  >
                    {song.title}
                  </Link>
                  {song.key && <Badge>{song.key}</Badge>}
                  {song.tags.map((t) => (
                    <Badge key={t} tone="accent">
                      {t}
                    </Badge>
                  ))}
                </div>
                <div className="mt-0.5 truncate text-sm text-ink-mute">
                  {[song.author, song.firstLine].filter(Boolean).join(' · ') || 'Без тексту'}
                </div>
              </div>
              <div className="hidden shrink-0 text-right text-xs text-ink-mute sm:block">
                <div>{plural(song.slideCount, 'слайд', 'слайди', 'слайдів')}</div>
                <div>{formatDate(song.updatedAt)}</div>
              </div>
              {editable && (
                <div className="flex shrink-0 items-center gap-0.5">
                  <Link href={`/songs/${song.id}/edit`} aria-label={`Редагувати «${song.title}»`}>
                    <Button variant="ghost" size="sm" className="size-8 px-0" tabIndex={-1}>
                      <Pencil className="size-4" />
                    </Button>
                  </Link>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-8 px-0 hover:text-danger"
                    onClick={() => setToDelete(song)}
                    aria-label={`Видалити «${song.title}»`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </Card>
      )}

      {data && pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Назад
          </Button>
          <span className="text-ink-mute">
            {page} з {pages}
          </span>
          <Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Далі
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={`Видалити «${toDelete?.title ?? ''}»?`}
        text="Пісня зникне з бібліотеки та з усіх сетлістів."
        onConfirm={remove}
        loading={deleting}
      />
    </>
  );
}
