'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Archive, CalendarDays, Copy, Play, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { nextOccurrence, SetlistZ, type SetlistSummary, type ServiceProfile } from '@ws/shared';
import {
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorNote,
  Field,
  Input,
  Select,
  Textarea,
  PageHeader,
  PageLoading,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { canEdit } from '@/lib/auth';
import { openDisplayWindow, warmDisplayRoute } from '@/lib/display-window';
import { keys, useMe, useProfiles, useSetlists } from '@/lib/queries';
import { splitProgramText, storePastedProgram } from '@/lib/program-text';
import { splitSetlists } from '@/lib/setlist-archive';
import { toast } from '@/lib/toast';
import { cn, formatDateTime, nextSunday, plural, toLocalInput } from '@/lib/utils';

export default function SetlistsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const editable = canEdit(me?.role);
  const setlists = useSetlists();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('Недільне служіння');
  const [date, setDate] = useState(() => toLocalInput(nextSunday().toISOString()));
  const [templateId, setTemplateId] = useState('');
  /** Програма текстом: пункти додадуться на сторінці програми. */
  const [programText, setProgramText] = useState('');
  const profiles = useProfiles();
  const [profileId, setProfileId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);

  /** Вибір типу служіння підставляє його назву та найближчу дату за розкладом. */
  function pickProfile(id: string) {
    setProfileId(id || null);
    const profile = profiles.data?.find((p) => p.id === id);
    if (!profile) return;
    setName(profile.name);
    setDate(toLocalInput(nextOccurrence(profile).toISOString()));
  }
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<SetlistSummary | null>(null);

  // Сторінка екрана має відкритися за лічені секунди — прогріваємо її заздалегідь.
  useEffect(() => {
    if (me) warmDisplayRoute(me.team.roomCode);
  }, [me]);

  /** Як у PowerPoint: екран одразу відкривається на другому моніторі, пульт — тут. */
  function startShow(id: string) {
    if (me) void openDisplayWindow(me.team.roomCode);
    router.push(`/control/${id}?start=1`);
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { name, date: new Date(date).toISOString(), profileId };
      const created = await api.post(
        templateId ? `/setlists/${templateId}/duplicate` : '/setlists',
        // без вибраного типу лишається тип шаблону
        templateId && !profileId ? { ...body, profileId: undefined } : body,
        SetlistZ,
      );
      await queryClient.invalidateQueries({ queryKey: keys.setlists });
      const pasted = splitProgramText(programText);
      if (pasted.body) storePastedProgram(created.id, pasted.body);
      router.push(`/setlists/${created.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  async function duplicate(setlist: SetlistSummary) {
    try {
      const copy = await api.post(`/setlists/${setlist.id}/duplicate`, {}, SetlistZ);
      await queryClient.invalidateQueries({ queryKey: keys.setlists });
      toast.success('Створено копію на наступне служіння');
      router.push(`/setlists/${copy.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function remove() {
    if (!toDelete) return;
    setBusy(true);
    try {
      await api.del(`/setlists/${toDelete.id}`);
      await queryClient.invalidateQueries({ queryKey: keys.setlists });
      setToDelete(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // Пройдені служіння автоматично переходять в архів (усе, що було до сьогодні).
  const [tab, setTab] = useState<'current' | 'archive' | 'templates'>('current');
  const split = useMemo(
    () =>
      splitSetlists(
        (setlists.data ?? [])
          .filter((s) => !s.isTemplate)
          .filter((s) => !filter || s.profile?.id === filter),
      ),
    [setlists.data, filter],
  );
  const templates = (setlists.data ?? []).filter((s) => s.isTemplate);
  const shown =
    tab === 'templates' ? templates.filter((s) => !filter || s.profile?.id === filter) : split[tab];
  const profileList: ServiceProfile[] = profiles.data ?? [];

  const newButton = editable && (
    <Button
      variant="primary"
      onClick={() => {
        setTemplateId('');
        setProgramText('');
        setCreating(true);
      }}
    >
      <Plus className="size-4" /> Нове служіння
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Служіння"
        subtitle="Сетлісти: пісні, оголошення та презентації в порядку показу"
        actions={newButton}
      />

      {setlists.error ? (
        <ErrorNote>{errorMessage(setlists.error)}</ErrorNote>
      ) : !setlists.data ? (
        <PageLoading />
      ) : setlists.data.length === 0 ? (
        <EmptyState
          icon={<CalendarDays />}
          title="Ще немає жодного служіння"
          text="Створіть сетліст, додайте пісні з бібліотеки й запустіть показ."
          action={newButton}
        />
      ) : (
        <>
          <div
            className="mb-4 flex gap-1 rounded-lg bg-surface p-1 sm:w-fit"
            role="tablist"
            aria-label="Служіння"
          >
            {(
              [
                ['current', 'Актуальні', split.current.length],
                ['archive', 'Архів', split.archive.length],
                ['templates', 'Шаблони', templates.length],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-2 rounded-md px-4 py-1.5 text-sm transition-colors sm:flex-none',
                  tab === id ? 'bg-raised font-medium text-ink' : 'text-ink-mute hover:text-ink',
                )}
              >
                {id === 'archive' && <Archive className="size-4" aria-hidden />}
                {label}
                <span className="text-xs text-ink-mute tabular-nums">{count}</span>
              </button>
            ))}
          </div>

          {profileList.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-1.5" aria-label="Фільтр за типом">
              <button
                type="button"
                onClick={() => setFilter(null)}
                aria-pressed={filter === null}
                className={cn(
                  'rounded-full border px-3 py-1 text-sm',
                  filter === null ? 'border-accent bg-accent/15' : 'border-line text-ink-soft',
                )}
              >
                Усі
              </button>
              {profileList.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setFilter(filter === p.id ? null : p.id)}
                  aria-pressed={filter === p.id}
                  className={cn(
                    'flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm',
                    filter === p.id ? 'border-accent bg-accent/15' : 'border-line text-ink-soft',
                  )}
                >
                  <span
                    className="size-2 rounded-full"
                    style={{ background: p.color }}
                    aria-hidden
                  />
                  {p.name}
                </button>
              ))}
            </div>
          )}
          {shown.length === 0 && (
            <p className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-sm text-ink-mute">
              {tab === 'templates'
                ? 'Шаблонів ще немає. Відкрийте програму й натисніть «Зберегти як шаблон».'
                : tab === 'archive'
                  ? 'Архів порожній. Сюди автоматично потрапляють служіння, дата яких уже минула.'
                  : 'Немає запланованих служінь. Створіть нове або продублюйте служіння з архіву.'}
            </p>
          )}
          <div className={cn('grid gap-3 sm:grid-cols-2', tab === 'archive' && 'opacity-80')}>
            {shown.map((setlist) => (
              <Card key={setlist.id} className="flex flex-col p-4">
                <Link href={`/setlists/${setlist.id}`} className="group min-w-0">
                  <div className="flex items-center gap-2">
                    {setlist.profile && (
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ background: setlist.profile.color }}
                        title={setlist.profile.name}
                        aria-label={setlist.profile.name}
                      />
                    )}
                    <div className="truncate text-lg font-semibold group-hover:text-accent">
                      {setlist.name}
                    </div>
                  </div>
                  <div className="mt-0.5 text-sm text-ink-mute">
                    {setlist.isTemplate ? 'Шаблон' : formatDateTime(setlist.date)} ·{' '}
                    {plural(setlist.itemCount, 'елемент', 'елементи', 'елементів')}
                  </div>
                </Link>
                <div className="mt-4 flex items-center gap-2">
                  {!setlist.isTemplate ? (
                    <Button variant="primary" size="sm" onClick={() => startShow(setlist.id)}>
                      <Play className="size-4" /> Показ
                    </Button>
                  ) : (
                    editable && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setTemplateId(setlist.id);
                          setName(setlist.name);
                          setCreating(true);
                        }}
                      >
                        <Plus className="size-4" /> Створити з шаблону
                      </Button>
                    )
                  )}
                  <Link href={`/setlists/${setlist.id}`}>
                    <Button size="sm">{editable ? 'Редагувати' : 'Переглянути'}</Button>
                  </Link>
                  <div className="flex-1" />
                  {editable && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="size-8 px-0"
                        onClick={() => duplicate(setlist)}
                        title="Копія на наступне служіння"
                        aria-label={`Дублювати «${setlist.name}»`}
                      >
                        <Copy className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="size-8 px-0 hover:text-danger"
                        onClick={() => setToDelete(setlist)}
                        aria-label={`Видалити «${setlist.name}»`}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      <Dialog open={creating} onOpenChange={setCreating} title="Нове служіння">
        <form onSubmit={create} className="space-y-4">
          {profileList.length > 0 && (
            <Field label="Тип служіння">
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Тип служіння">
                {profileList.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-label={p.name}
                    aria-checked={profileId === p.id}
                    onClick={() => pickProfile(profileId === p.id ? '' : p.id)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm',
                      profileId === p.id
                        ? 'border-accent bg-accent/15 text-ink'
                        : 'border-line text-ink-soft hover:border-line-strong',
                    )}
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{ background: p.color }}
                      aria-hidden
                    />
                    {p.name}
                  </button>
                ))}
              </div>
            </Field>
          )}
          {templates.length > 0 && (
            <Field label="Шаблон">
              <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                <option value="">Порожня програма</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field
            label="Програма текстом (необов’язково)"
            hint="Вставте список з нотаток: розділи «Прославлення:», пункти «1. Назва (5хв)», назви пісень або посилання. Перший рядок стане назвою, дата «03.12» — датою."
          >
            <Textarea
              value={programText}
              rows={programText ? 6 : 2}
              onChange={(e) => {
                const text = e.target.value;
                setProgramText(text);
                const parsed = splitProgramText(text);
                if (parsed.name) setName(parsed.name);
                if (parsed.date) {
                  const at = new Date(date);
                  parsed.date.setHours(at.getHours() || 19, at.getMinutes());
                  setDate(toLocalInput(parsed.date.toISOString()));
                }
              }}
              placeholder={'Квартирник 03.12\nПрославлення:\n1. Тобі за все слава\n2. Скажу Ісус'}
              aria-label="Програма текстом"
            />
          </Field>
          <Field label="Назва">
            <Input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </Field>
          <Field label="Дата і час">
            <Input
              type="datetime-local"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreating(false)}>
              Скасувати
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Створити
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={`Видалити «${toDelete?.name ?? ''}»?`}
        text="Пісні в бібліотеці залишаться."
        onConfirm={remove}
        loading={busy}
      />
    </>
  );
}
