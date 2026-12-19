'use client';

/**
 * Швидке складання сценарію служіння. Один рядок введення внизу списку:
 *  - друкуєте назву → список збігів із бібліотеки, Enter додає перший (↑/↓ — вибір);
 *  - вставляєте посилання → пісня стає в чергу імпорту, а ви додаєте далі, не чекаючи;
 *  - вставляєте кілька рядків (посилання та/або назви) → усі додаються по порядку;
 *  - вставляєте текст пісні → він імпортується як нова пісня.
 * Після кожного додавання фокус лишається в рядку.
 */
import { FileUp, Link2, Loader2, Music, Plus, Search } from 'lucide-react';
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { SongListZ, SongZ, type SongListItem } from '@ws/shared';
import { api, errorMessage } from '@/lib/api';
import { useSongs } from '@/lib/queries';
import { LYRICS_ACCEPT, quickImport, quickImportFile } from '@/lib/quick-import';
import {
  blankDraft,
  classifyQuickInput,
  normalizeTitle,
  type ProgramLine,
  isUrlLine,
  pendingDraft,
  pickBestMatch,
  songDraft,
  type DraftItem,
} from '@/lib/setlist-editor';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

type Props = {
  /** Додати рядки в кінець сценарію (у переданому порядку). */
  onAdd: (drafts: DraftItem[]) => void;
  /** Замінити тимчасовий рядок готовою піснею або позначити помилку. */
  onResolve: (key: string, next: DraftItem | { error: string }) => void;
  /** Текст, який треба одразу додати (програма, вставлена під час створення). */
  initial?: string | null;
};

const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '');

async function searchBest(title: string): Promise<SongListItem | null> {
  const list = await api.get(`/songs?q=${encodeURIComponent(title)}`, SongListZ);
  return pickBestMatch(list.items, title);
}

export function QuickAddBar({ onAdd, onResolve, initial }: Props) {
  const [value, setValue] = useState('');
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);

  const kind = classifyQuickInput(value);
  const searching = kind.kind === 'single' && !kind.isUrl;

  useEffect(() => {
    const timer = setTimeout(() => setQ(searching ? value.trim() : ''), 150);
    return () => clearTimeout(timer);
  }, [value, searching]);
  useEffect(() => setActive(0), [q]);

  const songs = useSongs({ q, tag: '', page: 1 });
  const results = searching && q ? (songs.data?.items.slice(0, 8) ?? []) : [];

  const clear = () => {
    setValue('');
    input.current?.focus();
  };

  /** Пісня з бібліотеки → готовий рядок (на місці тимчасового, якщо передано key). */
  async function loadSong(songId: string, key: string): Promise<void> {
    try {
      const song = await api.get(`/songs/${songId}`, SongZ);
      onResolve(key, songDraft(song, key));
    } catch (err) {
      onResolve(key, { error: errorMessage(err) });
    }
  }

  /** Посилання або текст → імпорт у фоні; рядок уже стоїть на своєму місці. */
  async function importInto(source: string, key: string): Promise<void> {
    try {
      const imported = await quickImport(source);
      await loadSong(imported.songId, key);
    } catch (err) {
      onResolve(key, { error: errorMessage(err) });
    }
  }

  function addFromLibrary(song: SongListItem): void {
    const placeholder = pendingDraft(song.title);
    onAdd([placeholder]);
    void loadSong(song.id, placeholder.key);
    clear();
  }

  /** Назва без готової видачі: рядок стає на місце одразу, збіг шукається у фоні. */
  function addByTitle(title: string): void {
    const placeholder = pendingDraft(title);
    onAdd([placeholder]);
    void searchBest(title)
      .then((song) =>
        song
          ? loadSong(song.id, placeholder.key)
          : onResolve(placeholder.key, {
              error: `«${title}» не знайдено в бібліотеці. Додайте пісню за посиланням.`,
            }),
      )
      .catch((err) => onResolve(placeholder.key, { error: errorMessage(err) }));
    clear();
  }

  function addLink(url: string): void {
    const placeholder = pendingDraft(`Імпортую ${shortUrl(url)}`);
    onAdd([placeholder]);
    void importInto(url, placeholder.key);
  }

  /** Кілька файлів: кожен стає окремою піснею. */
  function addFiles(files: File[]): void {
    const drafts = files.map((f) => pendingDraft(`Читаю слова: ${f.name}`));
    onAdd(drafts);
    files.forEach((file, i) => {
      const key = drafts[i]!.key;
      quickImportFile(file)
        .then((song) => loadSong(song.songId, key))
        .catch((err) => onResolve(key, { error: errorMessage(err) }));
    });
  }

  function addLyrics(text: string): void {
    const firstLine = text.trim().split('\n')[0]!.slice(0, 40);
    const placeholder = pendingDraft(`Імпортую текст «${firstLine}…»`);
    onAdd([placeholder]);
    void importInto(text, placeholder.key);
  }

  /** Перелік посилань і назв: усі рядки одразу стають на свої місця й заповнюються по черзі. */
  async function addList(lines: string[], hasUrls: boolean, raw: string): Promise<void> {
    const titles = lines.filter((l) => !isUrlLine(l));
    setBusy(true);
    try {
      const found = new Map<string, SongListItem | null>();
      await Promise.all(
        titles.map(async (t) => found.set(t, await searchBest(t).catch(() => null))),
      );

      // Перелік без посилань, де більшість рядків не знайдено, — це, найімовірніше, текст пісні.
      const matched = titles.filter((t) => found.get(t)).length;
      if (!hasUrls && matched < Math.ceil(titles.length / 2)) {
        addLyrics(raw);
        return;
      }

      const drafts = lines.map((line) =>
        pendingDraft(
          isUrlLine(line) ? `Імпортую ${shortUrl(line)}` : (found.get(line)?.title ?? line),
        ),
      );
      onAdd(drafts);
      lines.forEach((line, i) => {
        const key = drafts[i]!.key;
        if (isUrlLine(line)) void importInto(line, key);
        else {
          const song = found.get(line);
          if (song) void loadSong(song.id, key);
          else
            onResolve(key, {
              error: `«${line}» не знайдено в бібліотеці. Додайте пісню за посиланням.`,
            });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  /** Ціла програма: розділи, тривалість; пункт стає піснею, лише якщо назва точно збігається. */
  async function addProgram(lines: ProgramLine[]): Promise<void> {
    setBusy(true);
    try {
      const drafts = await Promise.all(
        lines.map(async (line): Promise<DraftItem> => {
          if (line.header) return blankDraft('HEADER', { title: line.title });
          const extra = { duration: line.duration };
          const match =
            line.duration === null ? await searchBest(line.title).catch(() => null) : null;
          if (match && normalizeTitle(match.title) === normalizeTitle(line.title)) {
            const song = await api.get(`/songs/${match.id}`, SongZ).catch(() => null);
            if (song) return { ...songDraft(song), ...extra };
          }
          return blankDraft('TEXT', { title: line.title, ...extra });
        }),
      );
      onAdd(drafts);
    } finally {
      setBusy(false);
    }
  }

  function submit(raw: string): void {
    const parsed = classifyQuickInput(raw);
    switch (parsed.kind) {
      case 'empty':
        return;
      case 'single':
        if (parsed.isUrl) {
          addLink(parsed.value);
          clear();
        } else if (q !== parsed.value || songs.isFetching) {
          // Enter натиснули раніше, ніж відповів пошук, — шукаємо найкращий збіг самі.
          addByTitle(parsed.value);
        } else if (results[active]) {
          addFromLibrary(results[active]);
        } else {
          toast.info('Такої пісні в бібліотеці немає. Вставте посилання на неї або її текст.');
        }
        return;
      case 'list':
        void addList(parsed.lines, parsed.hasUrls, raw);
        clear();
        return;
      case 'program':
        void addProgram(parsed.lines);
        clear();
        return;
      case 'lyrics':
        addLyrics(parsed.text);
        clear();
    }
  }

  // Вставлена під час створення програма додається один раз, щойно сторінка відкрилась.
  const started = useRef(false);
  useEffect(() => {
    if (!initial || started.current) return;
    started.current = true;
    submit(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- лише при першому показі
  }, [initial]);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit(value);
    } else if (e.key === 'ArrowDown' && results.length > 0) {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp' && results.length > 0) {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Escape') {
      setValue('');
    }
  }

  /** Кілька рядків або посилання з буфера додаються одразу, без натискання Enter. */
  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (value.trim()) return; // щось уже надруковано — звичайна вставка
    const pasted = e.clipboardData.getData('text');
    const parsed = classifyQuickInput(pasted);
    if (
      parsed.kind === 'list' ||
      parsed.kind === 'program' ||
      parsed.kind === 'lyrics' ||
      (parsed.kind === 'single' && parsed.isUrl)
    ) {
      e.preventDefault();
      submit(pasted);
    }
  }

  const Icon = busy ? Loader2 : kind.kind === 'single' && kind.isUrl ? Link2 : Search;
  return (
    <div className="relative">
      <div className="flex items-start gap-2 rounded-xl border border-dashed border-line-strong bg-surface px-3 py-2 focus-within:border-accent">
        <Icon
          className={cn('mt-2 size-4 shrink-0 text-ink-mute', busy && 'animate-spin')}
          aria-hidden
        />
        <textarea
          ref={input}
          value={value}
          rows={Math.min(6, Math.max(1, value.split('\n').length))}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder="Назва пісні — Enter, або вставте посилання, кілька посилань чи текст пісні"
          className="min-h-8 flex-1 resize-none bg-transparent py-1 text-sm placeholder:text-ink-mute focus:outline-none focus-visible:outline-none"
          aria-label="Швидке додавання до сценарію"
          aria-autocomplete="list"
          autoFocus
        />
        <label
          className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm text-ink-soft focus-within:outline-2 focus-within:outline-accent hover:bg-raised hover:text-ink"
          title="Взяти слова з презентації (PPTX, PDF) або документа"
        >
          <FileUp className="size-4" aria-hidden /> Слова з файлу
          <input
            type="file"
            multiple
            accept={LYRICS_ACCEPT}
            className="sr-only"
            data-testid="lyrics-file"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length > 0) addFiles(files);
            }}
          />
        </label>
      </div>

      {searching && q && (
        <ul
          className="absolute right-0 left-0 z-20 mt-1 max-h-80 overflow-y-auto rounded-xl border border-line bg-raised p-1 shadow-2xl"
          role="listbox"
          aria-label="Збіги в бібліотеці"
        >
          {results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-ink-mute">
              {songs.isFetching
                ? 'Шукаю…'
                : 'У бібліотеці немає. Вставте посилання на пісню або її текст.'}
            </li>
          ) : (
            results.map((song, i) => (
              <li key={song.id} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => addFromLibrary(song)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left',
                    i === active ? 'bg-line' : 'hover:bg-line/60',
                  )}
                >
                  {i === active ? (
                    <Plus className="size-4 shrink-0 text-accent" aria-hidden />
                  ) : (
                    <Music className="size-4 shrink-0 text-ink-mute" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{song.title}</span>
                    <span className="block truncate text-xs text-ink-mute">
                      {song.author ?? song.firstLine ?? ''}
                    </span>
                  </span>
                  {i === active && (
                    <kbd className="rounded bg-bg px-1.5 py-0.5 font-mono text-xs text-ink-mute">
                      Enter
                    </kbd>
                  )}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
