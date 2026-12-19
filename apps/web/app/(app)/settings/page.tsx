'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  CalendarClock,
  MonitorUp,
  RefreshCw,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import {
  MemberZ,
  ROLE_LABELS,
  ROLES,
  TeamZ,
  type Member,
  type Role,
  type TeamUpdate,
} from '@ws/shared';
import { ScreensDialog } from '@/components/control/ScreensDialog';
import { ProjectorSetup } from '@/components/control/ProjectorSetup';
import { BibleCard } from '@/components/settings/BibleCard';
import { TelegramCard } from '@/components/settings/TelegramCard';
import { ProfilesCard } from '@/components/settings/ProfilesCard';
import { StartSlideCard } from '@/components/setlist/StartSlideCard';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  ErrorNote,
  Field,
  Input,
  PageHeader,
  PageLoading,
  Select,
  Switch,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { canEdit } from '@/lib/auth';
import { keys, useMe, useMembers, useThemes } from '@/lib/queries';
import { toast } from '@/lib/toast';

const MembersZ = z.array(MemberZ);

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const isAdmin = me?.role === 'ADMIN';
  const canConfig = canEdit(me?.role);
  const themes = useThemes();
  const members = useMembers(isAdmin);
  const [name, setName] = useState<string | null>(null);
  const [confirmCode, setConfirmCode] = useState(false);
  const [screensOpen, setScreensOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [toRemove, setToRemove] = useState<Member | null>(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'OPERATOR' as Role });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!me) return <PageLoading />;
  const team = me.team;

  async function updateTeam(patch: TeamUpdate) {
    try {
      await api.patch('/team', patch, TeamZ);
      await queryClient.invalidateQueries({ queryKey: keys.me });
      toast.success('Збережено');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function regenerateCode() {
    try {
      await api.post('/team/room-code', {}, TeamZ);
      await queryClient.invalidateQueries({ queryKey: keys.me });
      setConfirmCode(false);
      toast.success('Код кімнати змінено');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function addMember(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      const list = await api.post('/team/members', form, MembersZ);
      queryClient.setQueryData(keys.members, list);
      setAdding(false);
      setForm({ name: '', email: '', password: '', role: 'OPERATOR' });
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(member: Member, role: Role) {
    try {
      queryClient.setQueryData(
        keys.members,
        await api.patch(`/team/members/${member.userId}`, { role }, MembersZ),
      );
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function removeMember() {
    if (!toRemove) return;
    try {
      await api.del(`/team/members/${toRemove.userId}`);
      await queryClient.invalidateQueries({ queryKey: keys.members });
      setToRemove(null);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <>
      <PageHeader
        title="Налаштування"
        subtitle={
          isAdmin
            ? undefined
            : 'Назву команди, тему за замовчуванням і учасників змінює адміністратор'
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-5 p-5">
          <h2 className="text-lg font-semibold">Команда</h2>
          <Field label="Назва церкви або команди">
            <div className="flex gap-2">
              <Input
                value={name ?? team.name}
                onChange={(e) => setName(e.target.value)}
                disabled={!isAdmin}
              />
              {isAdmin && (
                <Button
                  disabled={name === null || name.trim() === '' || name === team.name}
                  onClick={() =>
                    name && updateTeam({ name: name.trim() }).then(() => setName(null))
                  }
                >
                  Зберегти
                </Button>
              )}
            </div>
          </Field>

          <Field label="Тема за замовчуванням">
            <Select
              value={team.defaultThemeId ?? ''}
              disabled={!isAdmin}
              onChange={(e) => updateTeam({ defaultThemeId: e.target.value || null })}
            >
              <option value="">Стандартна (чорний фон, білий текст)</option>
              {themes.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>

          <Switch
            checked={team.showCcli}
            disabled={!canConfig}
            onChange={(showCcli) => updateTeam({ showCcli })}
            label="Рядок ліцензії CCLI на останньому слайді пісні"
          />
        </Card>

        <Card className="space-y-4 p-5 lg:col-span-2">
          <div>
            <h2 className="text-lg font-semibold">Стартовий слайд і логотип</h2>
            <p className="mt-0.5 text-sm text-ink-mute">
              З цього слайда починається кожен показ. Те саме можна налаштувати на сторінці
              служіння.
            </p>
          </div>
          <StartSlideCard />
        </Card>

        <div className="space-y-6">
          {canConfig && (
            <Card className="space-y-3 p-5">
              <h2 className="font-semibold">Аудіо з Telegram</h2>
              <TelegramCard />
            </Card>
          )}
          <Card className="space-y-3 p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <CalendarClock className="size-5 text-accent" aria-hidden /> Типи служінь
            </h2>
            <ProfilesCard editable={canConfig} themes={themes.data ?? []} />
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <BookOpen className="size-5 text-accent" aria-hidden /> Біблія
            </h2>
            <BibleCard editable={canConfig} isAdmin={isAdmin} />
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <MonitorUp className="size-5 text-accent" aria-hidden /> Проектор
            </h2>
            <ProjectorSetup variant="card" />
            <Button onClick={() => setScreensOpen(true)}>Екрани: для всіх і для співаків</Button>
            <ScreensDialog open={screensOpen} onOpenChange={setScreensOpen} />
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="text-lg font-semibold">Кімната показу</h2>
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-lg border border-line bg-bg px-4 py-2 font-mono text-2xl font-bold tracking-[0.3em]">
                {team.roomCode}
              </span>
              {isAdmin && (
                <Button onClick={() => setConfirmCode(true)}>
                  <RefreshCw className="size-4" /> Новий код
                </Button>
              )}
            </div>
            <p className="text-sm text-ink-mute">
              Екран проектора відкривається за адресою{' '}
              <span className="font-mono text-ink-soft">/display/{team.roomCode}</span> на
              будь-якому пристрої — вхід не потрібен, достатньо коду.
            </p>
          </Card>

          <Card className="space-y-2 p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="size-5 text-accent" aria-hidden /> ШІ-розмітка пісень
            </h2>
            {me.aiEnabled ? (
              <Badge tone="ok">Увімкнено</Badge>
            ) : (
              <>
                <Badge tone="warn">Ключ не налаштовано</Badge>
                <p className="text-sm text-ink-mute">
                  Імпорт працює на простому парсері. Щоб увімкнути ШІ, задайте{' '}
                  <span className="font-mono">AI_PROVIDER</span> і{' '}
                  <span className="font-mono">AI_API_KEY</span> у файлі{' '}
                  <span className="font-mono">.env</span> на сервері та перезапустіть worker.
                </p>
              </>
            )}
          </Card>
        </div>

        {isAdmin && (
          <Card className="p-5 lg:col-span-2">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Учасники</h2>
              <Button onClick={() => setAdding(true)}>
                <UserPlus className="size-4" /> Додати
              </Button>
            </div>
            {members.error ? (
              <ErrorNote>{errorMessage(members.error)}</ErrorNote>
            ) : !members.data ? (
              <PageLoading />
            ) : (
              <ul className="divide-y divide-line">
                {members.data.map((member) => (
                  <li key={member.userId} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {member.name ?? member.email}
                        {member.userId === me.user.id && (
                          <span className="ml-2 text-sm font-normal text-ink-mute">(ви)</span>
                        )}
                      </div>
                      <div className="truncate text-sm text-ink-mute">{member.email}</div>
                    </div>
                    <Select
                      value={member.role}
                      onChange={(e) => changeRole(member, e.target.value as Role)}
                      className="h-9 w-44"
                      aria-label={`Роль: ${member.email}`}
                    >
                      {ROLES.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </Select>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-8 px-0 hover:text-danger"
                      disabled={member.userId === me.user.id}
                      onClick={() => setToRemove(member)}
                      aria-label={`Видалити ${member.email}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-ink-mute">
              Адміністратор керує командою. Редактор змінює пісні, сетлісти, теми й фони. Оператор
              лише веде показ.
            </p>
          </Card>
        )}
      </div>

      <ConfirmDialog
        open={confirmCode}
        onOpenChange={setConfirmCode}
        title="Створити новий код кімнати?"
        text="Старий код і QR-коди пультів перестануть працювати. Екран доведеться відкрити за новою адресою."
        confirmLabel="Створити"
        onConfirm={regenerateCode}
      />

      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => !open && setToRemove(null)}
        title={`Видалити ${toRemove?.email ?? ''}?`}
        text="Користувач втратить доступ до команди."
        onConfirm={removeMember}
      />

      <Dialog
        open={adding}
        onOpenChange={setAdding}
        title="Новий учасник"
        description="Передайте людині пошту й пароль — вона зможе увійти одразу."
      >
        <form onSubmit={addMember} className="space-y-4">
          <Field label="Ім'я">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              autoFocus
            />
          </Field>
          <Field label="Електронна пошта">
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
            />
          </Field>
          <Field label="Пароль" hint="Щонайменше 8 символів">
            <Input
              type="text"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              minLength={8}
              required
              autoComplete="off"
            />
          </Field>
          <Field label="Роль">
            <Select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
            >
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          </Field>
          {formError && <ErrorNote>{formError}</ErrorNote>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Скасувати
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Додати
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
