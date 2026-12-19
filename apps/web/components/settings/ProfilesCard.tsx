'use client';

import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Image as ImageIcon, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  ServiceProfileZ,
  WEEKDAYS_UK,
  type ServiceProfile,
  type ServiceProfileFields,
  type Theme,
} from '@ws/shared';
import { LogoPicker } from '@/components/media/LogoPicker';
import { Button, ConfirmDialog, Dialog, Field, Input, Select } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { keys, useProfiles } from '@/lib/queries';
import { toast } from '@/lib/toast';

const COLORS = ['#F5B83D', '#38BDF8', '#A3E635', '#F472B6', '#C084FC', '#FB923C', '#34D399', '#F87171'];

const EMPTY: ServiceProfileFields = {
  name: '',
  weekday: 0,
  time: '10:00',
  themeId: null,
  logoMediaId: null,
  startSlideText: null,
  color: COLORS[0]!,
};

/**
 * Типи служінь: недільне, молодіжне, молитовне… Кожен має свою назву за замовчуванням,
 * день і час, тему, логотип і текст стартового слайда. «Нове служіння» підставляє їх само.
 */
export function ProfilesCard({ editable, themes }: { editable: boolean; themes: Theme[] }) {
  const queryClient = useQueryClient();
  const profiles = useProfiles();
  const [editing, setEditing] = useState<{ id: string | null; draft: ServiceProfileFields } | null>(
    null,
  );
  const [logoName, setLogoName] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [toDelete, setToDelete] = useState<ServiceProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.profiles });

  const open = (p: ServiceProfile | null) => {
    setLogoName(p?.logo ? 'логотип вибрано' : null);
    setEditing({
      id: p?.id ?? null,
      draft: p
        ? {
            name: p.name,
            weekday: p.weekday,
            time: p.time,
            themeId: p.themeId,
            logoMediaId: p.logoMediaId,
            startSlideText: p.startSlideText,
            color: p.color,
          }
        : { ...EMPTY, color: COLORS[(profiles.data?.length ?? 0) % COLORS.length]! },
    });
  };
  const set = <K extends keyof ServiceProfileFields>(key: K, value: ServiceProfileFields[K]) =>
    setEditing((e) => (e ? { ...e, draft: { ...e.draft, [key]: value } } : e));

  async function save() {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing.id) await api.patch(`/profiles/${editing.id}`, editing.draft, ServiceProfileZ);
      else await api.post('/profiles', editing.draft, ServiceProfileZ);
      await refresh();
      await queryClient.invalidateQueries({ queryKey: keys.setlists });
      setEditing(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!toDelete) return;
    setBusy(true);
    try {
      await api.del(`/profiles/${toDelete.id}`);
      await refresh();
      setToDelete(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const list = profiles.data ?? [];

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-mute">
        Недільне, молодіжне, молитовне… Для кожного — свій час, тема, логотип і текст стартового
        слайда; «Нове служіння» підставляє їх само.
      </p>
      {list.length === 0 && (
        <p className="rounded-lg border border-dashed border-line px-4 py-3 text-sm text-ink-mute">
          Типів ще немає. Створіть, наприклад, «Недільне служіння» (нд 10:00) і «Молодіжне» (сб 18:00).
        </p>
      )}
      <ul className="space-y-1.5">
        {list.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
            <span className="size-3 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{p.name}</div>
              <div className="text-xs text-ink-mute">
                {p.weekday !== null ? WEEKDAYS_UK[p.weekday] : 'без розкладу'}
                {p.time ? ` · ${p.time}` : ''}
                {p.themeId ? ` · ${themes.find((t) => t.id === p.themeId)?.name ?? 'тема'}` : ''}
                {p.logo ? ' · лого' : ''}
              </div>
            </div>
            {editable && (
              <>
                <Button size="sm" variant="ghost" onClick={() => open(p)}>
                  Змінити
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="size-8 px-0 hover:text-danger"
                  onClick={() => setToDelete(p)}
                  aria-label={`Видалити тип «${p.name}»`}
                >
                  <Trash2 className="size-4" />
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <Button onClick={() => open(null)}>
          <Plus className="size-4" /> Додати тип служіння
        </Button>
      )}

      <Dialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing?.id ? 'Тип служіння' : 'Новий тип служіння'}
      >
        {editing && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Field label="Назва">
              <Input
                value={editing.draft.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="Молодіжне служіння"
                required
                autoFocus
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="День тижня">
                <Select
                  value={editing.draft.weekday === null ? '' : String(editing.draft.weekday)}
                  onChange={(e) => set('weekday', e.target.value === '' ? null : Number(e.target.value))}
                >
                  <option value="">Без розкладу</option>
                  {WEEKDAYS_UK.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Час">
                <Input
                  type="time"
                  value={editing.draft.time ?? ''}
                  onChange={(e) => set('time', e.target.value || null)}
                />
              </Field>
            </div>
            <Field label="Тема оформлення">
              <Select
                value={editing.draft.themeId ?? ''}
                onChange={(e) => set('themeId', e.target.value || null)}
              >
                <option value="">Тема команди</option>
                {themes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Текст стартового слайда" hint="Порожньо — назва служіння">
              <Input
                value={editing.draft.startSlideText ?? ''}
                onChange={(e) => set('startSlideText', e.target.value || null)}
                placeholder="Молодіжка · субота 18:00"
              />
            </Field>
            <div>
              <span className="mb-1.5 block text-sm font-medium text-ink-soft">Логотип</span>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => setPickerOpen(true)}>
                  <ImageIcon className="size-4" />{' '}
                  {editing.draft.logoMediaId ? 'Змінити' : 'Вибрати'}
                </Button>
                {editing.draft.logoMediaId && (
                  <>
                    <span className="text-xs text-ink-mute">{logoName}</span>
                    <Button size="sm" variant="ghost" onClick={() => set('logoMediaId', null)}>
                      Як у команди
                    </Button>
                  </>
                )}
              </div>
            </div>
            <div>
              <span className="mb-1.5 block text-sm font-medium text-ink-soft">Колір позначки</span>
              <div className="flex gap-1.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Колір ${c}`}
                    aria-pressed={editing.draft.color === c}
                    onClick={() => set('color', c)}
                    className="size-7 rounded-full border-2"
                    style={{ background: c, borderColor: editing.draft.color === c ? '#fff' : 'transparent' }}
                  />
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(null)}>
                Скасувати
              </Button>
              <Button type="submit" variant="primary" loading={busy}>
                <CalendarClock className="size-4" /> Зберегти
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      <LogoPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        selectedId={editing?.draft.logoMediaId}
        clearLabel="Як у команди"
        onPick={(media) => {
          setLogoName(media?.name ?? null);
          set('logoMediaId', media?.id ?? null);
        }}
      />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Видалити тип «${toDelete?.name ?? ''}»?`}
        text="Служіння цього типу лишаться, але без позначки й своїх налаштувань."
        onConfirm={remove}
        loading={busy}
      />
    </div>
  );
}
