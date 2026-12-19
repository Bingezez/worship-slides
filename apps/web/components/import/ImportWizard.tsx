'use client';

/**
 * Майстер імпорту (розділ 11.2):
 * 1. Джерело — «Посилання» / «Вставити текст» / «Файл».
 * 2. Обробка — «Завантаження → Очищення → ШІ-розмітка» (подія import:progress).
 * 3. Рев'ю — редактор секцій, прев'ю слайдів, попередження жовтими плашками, «Зберегти».
 *
 * Якщо посилання веде на добірку (плейлист), замість рев'ю показується список пісень:
 * вибрані імпортуються масово одразу в бібліотеку, за бажанням — у новий сетліст.
 */
import {
  Check,
  ClipboardPaste,
  ExternalLink,
  FileUp,
  Link2,
  ListMusic,
  Loader2,
  Pencil,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BatchResultZ,
  CollectionResultZ,
  ImportedSongZ,
  ImportJobZ,
  JobIdZ,
  UPLOAD_RULES,
  type BatchResult,
  type CollectionResult,
  type ImportedSong,
  type ImportProgress,
  type ImportStatus,
} from '@ws/shared';
import { SongForm } from '@/components/song/SongForm';
import {
  Badge,
  Button,
  Card,
  ErrorNote,
  Field,
  Input,
  PageHeader,
  Switch,
  Textarea,
  WarnNote,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useJobEvents } from '@/lib/live';
import { useMe } from '@/lib/queries';
import { fromSong } from '@/lib/song-editor';
import { LYRICS_ACCEPT, lyricsMime } from '@/lib/quick-import';
import { uploadFile } from '@/lib/upload';
import { cn, plural } from '@/lib/utils';

type Source = 'url' | 'text' | 'file';

const SOURCES: Array<{ id: Source; label: string; icon: typeof Link2 }> = [
  { id: 'url', label: 'Посилання', icon: Link2 },
  { id: 'text', label: 'Вставити текст', icon: ClipboardPaste },
  { id: 'file', label: 'Файл', icon: FileUp },
];

const STEPS: Array<{ status: ImportStatus; label: string }> = [
  { status: 'fetching', label: 'Завантаження' },
  { status: 'cleaning', label: 'Очищення' },
  { status: 'ai', label: 'Розмітка' },
];
const ORDER: ImportStatus[] = ['queued', 'fetching', 'cleaning', 'ai', 'done'];
const FILE_ACCEPT = LYRICS_ACCEPT;
const POLL_MS = 1500;

function mimeOf(file: File): string {
  const known = lyricsMime(file.name);
  if (known) return known;
  if (file.type) return file.type;
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'docx')
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext === 'pdf') return 'application/pdf';
  return 'text/plain';
}

/** Крок вибору пісень із добірки. */
function CollectionStep({
  collection,
  jobId,
  onStart,
  onCancel,
}: {
  collection: CollectionResult;
  jobId: string;
  onStart: (batchJobId: string, total: number) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(collection.songs.map((s) => s.url)),
  );
  const [createSetlist, setCreateSetlist] = useState(true);
  const [setlistName, setSetlistName] = useState(collection.name);
  const [tags, setTags] = useState(collection.name.slice(0, 40));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = (url: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });

  async function start() {
    setError(null);
    setBusy(true);
    try {
      const { jobId: batchJobId } = await api.post(
        '/import/batch',
        {
          collectionJobId: jobId,
          urls: collection.songs.map((s) => s.url).filter((u) => selected.has(u)),
          setlistName: createSetlist ? setlistName.trim() || collection.name : null,
          tags: tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        },
        JobIdZ,
      );
      onStart(batchJobId, selected.size);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={collection.name}
        subtitle={`Добірка: ${plural(collection.songs.length, 'пісня', 'пісні', 'пісень')}. Вибрані пісні буде імпортовано в бібліотеку одразу, без перевірки кожної — потім їх можна відредагувати.`}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="divide-y divide-line">
          <div className="flex items-center gap-3 px-4 py-2 text-sm text-ink-mute">
            <button
              type="button"
              className="text-accent hover:underline"
              onClick={() => setSelected(new Set(collection.songs.map((s) => s.url)))}
            >
              Вибрати всі
            </button>
            <button
              type="button"
              className="text-accent hover:underline"
              onClick={() => setSelected(new Set())}
            >
              Зняти всі
            </button>
            <span className="ml-auto">
              {plural(selected.size, 'вибрана', 'вибрані', 'вибрано')}
            </span>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {collection.songs.map((song, i) => (
              <label
                key={song.url}
                className="flex cursor-pointer items-center gap-3 px-4 py-2 hover:bg-raised"
              >
                <input
                  type="checkbox"
                  checked={selected.has(song.url)}
                  onChange={() => toggle(song.url)}
                  className="size-4 accent-accent"
                />
                <span className="w-6 text-right text-xs text-ink-mute tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{song.title}</span>
                  {song.author && (
                    <span className="block truncate text-xs text-ink-mute">{song.author}</span>
                  )}
                </span>
                <a
                  href={song.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-ink-mute hover:text-ink"
                  aria-label="Відкрити джерело"
                >
                  <ExternalLink className="size-4" />
                </a>
              </label>
            ))}
          </div>
        </Card>

        <Card className="space-y-4 p-4 lg:sticky lg:top-20 lg:self-start">
          <Switch
            checked={createSetlist}
            onChange={setCreateSetlist}
            label="Створити сетліст із цих пісень"
          />
          {createSetlist && (
            <Field label="Назва сетліста">
              <Input value={setlistName} onChange={(e) => setSetlistName(e.target.value)} />
            </Field>
          )}
          <Field label="Теги для пісень" hint="Через кому">
            <Input value={tags} onChange={(e) => setTags(e.target.value)} />
          </Field>
          <p className="text-xs text-ink-mute">
            Сайт читається по одній сторінці з паузою, тому{' '}
            {plural(selected.size, 'пісня', 'пісні', 'пісень')} займе близько{' '}
            {Math.max(1, Math.ceil((selected.size * 4) / 60))} хв.
          </p>
          {error && <ErrorNote>{error}</ErrorNote>}
          <Button
            variant="primary"
            className="w-full"
            disabled={selected.size === 0}
            loading={busy}
            onClick={start}
          >
            <ListMusic className="size-4" /> Імпортувати {selected.size > 0 ? selected.size : ''}
          </Button>
          <Button variant="ghost" className="w-full" onClick={onCancel}>
            Скасувати
          </Button>
        </Card>
      </div>
    </>
  );
}

const BATCH_TONE = { done: 'ok', exists: 'neutral', failed: 'warn' } as const;
const BATCH_LABEL = { done: 'Імпортовано', exists: 'Уже була', failed: 'Помилка' } as const;

/** Прогрес і підсумок масового імпорту. */
function BatchStep({
  result,
  done,
  progress,
  onReset,
}: {
  result: BatchResult | null;
  done: boolean;
  progress: { done: number; total: number };
  onReset: () => void;
}) {
  const items = result?.items ?? [];
  const imported = items.filter((i) => i.status === 'done').length;
  const existed = items.filter((i) => i.status === 'exists').length;
  const failed = items.filter((i) => i.status === 'failed').length;
  return (
    <>
      <PageHeader
        title={done ? 'Імпорт завершено' : 'Імпортую пісні…'}
        subtitle={
          done
            ? [
                `${plural(imported, 'пісня', 'пісні', 'пісень')} додано`,
                existed ? `${existed} уже були в бібліотеці` : null,
                failed ? `${failed} з помилкою` : null,
              ]
                .filter(Boolean)
                .join(', ')
            : `${progress.done} з ${progress.total}`
        }
        actions={
          done && (
            <>
              {result?.setlistId && (
                <Link href={`/setlists/${result.setlistId}`}>
                  <Button variant="primary">
                    <ListMusic className="size-4" /> Відкрити сетліст
                  </Button>
                </Link>
              )}
              <Button onClick={onReset}>Імпортувати ще</Button>
            </>
          )
        }
      />
      {!done && (
        <div
          className="mb-4 h-2 overflow-hidden rounded-full bg-raised"
          role="progressbar"
          aria-valuenow={progress.done}
          aria-valuemax={progress.total}
        >
          <div
            className="h-full bg-accent transition-all"
            style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }}
          />
        </div>
      )}
      <Card className="divide-y divide-line">
        {items.length === 0 && <p className="p-4 text-sm text-ink-mute">Починаю…</p>}
        {items.map((item) => (
          <div key={item.url} className="flex items-start gap-3 px-4 py-2.5">
            <Badge tone={BATCH_TONE[item.status]} className="mt-0.5 w-24 justify-center">
              {BATCH_LABEL[item.status]}
            </Badge>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{item.title}</div>
              {item.error && <div className="text-xs text-danger">{item.error}</div>}
              {item.warnings.length > 0 && (
                <div className="text-xs text-warn">{item.warnings.join(' · ')}</div>
              )}
            </div>
            {item.songId && (
              <Link
                href={`/songs/${item.songId}/edit`}
                className="text-ink-mute hover:text-ink"
                aria-label={`Редагувати «${item.title}»`}
              >
                <Pencil className="size-4" />
              </Link>
            )}
          </div>
        ))}
      </Card>
    </>
  );
}

export function ImportWizard() {
  const { data: me } = useMe();
  const [source, setSource] = useState<Source>('url');
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [result, setResult] = useState<ImportedSong | null>(null);
  const [collection, setCollection] = useState<{ jobId: string; data: CollectionResult } | null>(
    null,
  );
  const [batch, setBatch] = useState<{
    jobId: string;
    result: BatchResult | null;
    done: boolean;
    progress: { done: number; total: number };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const jobRef = useRef<string | null>(null);
  jobRef.current = jobId;

  const refresh = useCallback(async (id: string) => {
    try {
      const job = await api.get(`/import/jobs/${id}`, ImportJobZ);
      if (jobRef.current !== id) return;
      setStatus(job.status);
      if (job.kind === 'batch') {
        const parsed = job.result ? BatchResultZ.parse(job.result) : null;
        setBatch((b) => (b ? { ...b, result: parsed, done: job.status === 'done' } : b));
        if (job.status === 'failed') {
          setError(job.error ?? 'Не вдалося виконати масовий імпорт');
          setJobId(null);
        } else if (job.status === 'done') {
          setJobId(null);
        }
        return;
      }
      if (job.status === 'failed') {
        setError(job.error ?? 'Не вдалося імпортувати пісню');
        setJobId(null);
      } else if (job.status === 'done' && job.kind === 'collection') {
        setCollection({ jobId: id, data: CollectionResultZ.parse(job.result) });
        setJobId(null);
      } else if (job.status === 'done') {
        setResult(ImportedSongZ.parse(job.result));
        setJobId(null);
      }
    } catch (err) {
      if (jobRef.current !== id) return;
      setError(errorMessage(err));
      setJobId(null);
    }
  }, []);

  // Прогрес приходить сокетом; опитування — запасний шлях, якщо сокет недоступний.
  const onImport = useCallback(
    (progress: ImportProgress) => {
      if (progress.jobId !== jobRef.current) return;
      setStatus(progress.status);
      if (progress.progress) {
        const p = progress.progress;
        setBatch((b) => (b ? { ...b, progress: p } : b));
        void refresh(progress.jobId);
      }
      if (progress.status === 'done' || progress.status === 'failed') void refresh(progress.jobId);
    },
    [refresh],
  );
  useJobEvents({ onImport });

  useEffect(() => {
    if (!jobId) return;
    const timer = setInterval(() => void refresh(jobId), POLL_MS);
    return () => clearInterval(timer);
  }, [jobId, refresh]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      let job: { jobId: string };
      if (source === 'url') {
        job = await api.post('/import/url', { url: url.trim() }, JobIdZ);
      } else if (source === 'text') {
        job = await api.post('/import/text', { text }, JobIdZ);
      } else {
        if (!file) throw new Error('Виберіть файл');
        const key = await uploadFile(file, 'import', file.name, mimeOf(file));
        job = await api.post('/import/file', { key, fileName: file.name }, JobIdZ);
      }
      setStatus('queued');
      setJobId(job.jobId);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setResult(null);
    setCollection(null);
    setBatch(null);
    setStatus(null);
    setJobId(null);
    setError(null);
    setUrl('');
  }

  // ── Масовий імпорт: прогрес і підсумок ──────────────────────────────────────
  if (batch) {
    return (
      <>
        {error && (
          <div className="mb-4">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
        <BatchStep
          result={batch.result}
          done={batch.done}
          progress={batch.progress}
          onReset={reset}
        />
      </>
    );
  }

  // ── Добірка: вибір пісень ───────────────────────────────────────────────────
  if (collection) {
    return (
      <CollectionStep
        collection={collection.data}
        jobId={collection.jobId}
        onCancel={reset}
        onStart={(batchJobId, total) => {
          setCollection(null);
          setBatch({ jobId: batchJobId, result: null, done: false, progress: { done: 0, total } });
          setStatus('queued');
          setJobId(batchJobId);
        }}
      />
    );
  }

  // ── Крок 3: рев'ю ──────────────────────────────────────────────────────────
  if (result) {
    return (
      <SongForm
        title="Перевірте пісню"
        initial={fromSong(result)}
        songId={null}
        onCancel={reset}
        notice={
          <div className="mb-5 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink-mute">
              {result.usedAi ? (
                <Badge tone="ok">
                  <Sparkles className="size-3" /> Розмітка ШІ
                </Badge>
              ) : (
                <Badge>Розмітка без ШІ</Badge>
              )}
              <span>Впевненість: {Math.round(result.confidence * 100)}%</span>
              {result.sourceUrl && <span className="truncate">· {result.sourceUrl}</span>}
            </div>
            {result.warnings.map((warning, i) => (
              <WarnNote key={i}>{warning}</WarnNote>
            ))}
          </div>
        }
      />
    );
  }

  // ── Крок 2: обробка ────────────────────────────────────────────────────────
  if (jobId && status) {
    const current = ORDER.indexOf(status);
    return (
      <>
        <PageHeader title="Обробка" subtitle="Зазвичай це займає до пів хвилини" />
        <Card className="mx-auto max-w-xl p-6">
          <ol className="space-y-4">
            {STEPS.map((step) => {
              const index = ORDER.indexOf(step.status);
              const done = current > index;
              const active = current === index;
              return (
                <li key={step.status} className="flex items-center gap-3">
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-full border',
                      done
                        ? 'border-ok bg-ok/15 text-ok'
                        : active
                          ? 'border-accent text-accent'
                          : 'border-line text-ink-mute',
                    )}
                  >
                    {done ? (
                      <Check className="size-4" />
                    ) : active ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : null}
                  </span>
                  <span className={cn(done || active ? 'text-ink' : 'text-ink-mute')}>
                    {step.status === 'ai' && me?.aiEnabled ? 'ШІ-розмітка' : step.label}
                  </span>
                </li>
              );
            })}
          </ol>
          <Button variant="ghost" className="mt-6" onClick={reset}>
            Скасувати
          </Button>
        </Card>
      </>
    );
  }

  // ── Крок 1: джерело ────────────────────────────────────────────────────────
  const maxFileMb = Math.round(UPLOAD_RULES.import.maxBytes / 1024 / 1024);
  return (
    <>
      <PageHeader
        title="Додати пісню"
        subtitle="Розмітку на куплети та приспіви буде зроблено автоматично"
      />
      <Card className="mx-auto max-w-2xl p-6">
        {me && !me.aiEnabled && (
          <div className="mb-4">
            <WarnNote>
              Ключ ШІ не налаштовано (AI_API_KEY), тому розмітка робиться простим парсером: секції
              за порожніми рядками та підписами «Куплет», «Приспів». Результат варто перевірити
              уважніше.
            </WarnNote>
          </div>
        )}
        <div className="mb-5 flex gap-1 rounded-lg bg-bg p-1" role="tablist" aria-label="Джерело">
          {SOURCES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={source === id}
              onClick={() => {
                setSource(id);
                setError(null);
              }}
              className={cn(
                'flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm transition-colors',
                source === id ? 'bg-raised font-medium text-ink' : 'text-ink-mute hover:text-ink',
              )}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="space-y-4">
          {source === 'url' && (
            <Field
              label="Посилання на пісню або плейлист"
              hint="Сторінка пісні — на перевірку перед збереженням; плейлист чи добірка — список пісень для масового імпорту. Читається одна сторінка, з повагою до robots.txt."
            >
              <Input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://…"
                required
                autoFocus
              />
            </Field>
          )}
          {source === 'text' && (
            <Field
              label="Текст пісні"
              hint="Можна з акордами та підписами секцій — зайве буде прибрано"
            >
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={14}
                placeholder={'Назва пісні\n\nКуплет 1:\n…\n\nПриспів:\n…'}
                required
                minLength={10}
                autoFocus
              />
            </Field>
          )}
          {source === 'file' && (
            <Field label="Файл із текстом" hint={`.pptx, .txt, .docx або .pdf, до ${maxFileMb} МБ`}>
              <Input
                type="file"
                accept={FILE_ACCEPT}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-raised file:px-3 file:py-1 file:text-sm file:text-ink"
                required
              />
            </Field>
          )}
          {error && <ErrorNote>{error}</ErrorNote>}
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={submitting}>
            Імпортувати
          </Button>
        </form>
      </Card>
    </>
  );
}
