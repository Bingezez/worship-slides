'use client';

/**
 * Екрани: який монітор що показує (слова для всіх / екран для співаків), що бачать співаки,
 * і як відкрити екран для співаків на іншому пристрої.
 */
import { useQueryClient } from '@tanstack/react-query';
import { Mic2, MonitorPlay, MonitorUp } from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';
import { RemoteTokenZ, TeamZ, type StageOptions } from '@ws/shared';
import { Badge, Button, Dialog, Select, Switch } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { canEdit } from '@/lib/auth';
import {
  detectScreens,
  openDisplayWindow,
  openStageWindow,
  planScreens,
  requestProjectorPermission,
  savedScreenRoles,
  saveScreenRoles,
  type ProjectorPermission,
  type ScreenChoice,
  type ScreenRole,
} from '@/lib/display-window';
import { keys, useMe } from '@/lib/queries';
import { useScreenStates, type ScreenState } from '@/lib/screen-registry';
import { toast } from '@/lib/toast';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const ROLE_LABEL: Record<ScreenRole, string> = {
  audience: 'Слова для всіх',
  stage: 'Для співаків',
  off: 'Не використовувати',
};

const STATE_LABEL: Record<ScreenState, string> = {
  closed: 'не відкрито',
  open: 'відкрито, ще не на весь екран',
  fullscreen: 'на весь екран ✓',
};

/** Що буде відкрито — одним реченням. */
export function screensSummary(choices: ScreenChoice[]): string {
  const stage = choices.some((c) => c.role === 'stage');
  if (choices.length === 0)
    return 'Додаткових моніторів не видно: показ відкриється вікном на цьому екрані.';
  if (choices.length === 1) return 'Один додатковий монітор: на ньому слова для всіх.';
  return stage
    ? 'Два монітори: на одному слова для всіх, на другому — екран для співаків.'
    : 'Слова для всіх — на вибраному моніторі. Екран для співаків не призначено.';
}

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

export function ScreensDialog({ open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const [permission, setPermission] = useState<ProjectorPermission | null>(null);
  const [choices, setChoices] = useState<ScreenChoice[]>([]);
  const [link, setLink] = useState<{ url: string; qr: string } | null>(null);
  const windows = useScreenStates();

  const refresh = useCallback(async () => {
    const found = await detectScreens();
    setPermission(found.permission);
    setChoices(found.choices);
  }, []);

  useEffect(() => {
    if (!open || !me) return;
    void refresh();
    let cancelled = false;
    (async () => {
      const { protocol, hostname, port } = window.location;
      let host = hostname;
      if (LOCAL.has(hostname)) {
        // Інший пристрій не відкриє localhost — підставляємо адресу комп'ютера в мережі.
        const remote = await api.post('/live/remote-token', {}, RemoteTokenZ).catch(() => null);
        host = remote?.lanHosts[0] ?? hostname;
      }
      const url = `${protocol}//${host}${port ? `:${port}` : ''}/stage/${me.team.roomCode}`;
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 240 });
      if (!cancelled) setLink({ url, qr });
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, me, refresh]);

  if (!me) return null;
  const { team } = me;
  const editable = canEdit(me.role);
  const stage = choices.find((c) => c.role === 'stage');
  const ready =
    windows.display === 'fullscreen' &&
    windows.next === null &&
    (!stage || windows.stage === 'fullscreen');

  function setRole(key: string, role: ScreenRole) {
    // Для всіх і для співаків — по одному монітору: попередній із цією роллю звільняється.
    const picked = choices.map((c) =>
      c.key === key
        ? { ...c, role }
        : role !== 'off' && c.role === role
          ? { ...c, role: 'off' as const }
          : c,
    );
    saveScreenRoles(picked);
    setChoices(
      planScreens(
        picked.map((c) => c.screen),
        savedScreenRoles(),
      ),
    );
  }

  async function setOption(patch: Partial<StageOptions>) {
    try {
      const saved = await api.patch('/team', { stage: { ...team.stage, ...patch } }, TeamZ);
      queryClient.setQueryData(keys.me, { ...me!, team: saved });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Екрани"
      description="Один екран — слова для всіх. Два — другий можна віддати співакам."
      wide
    >
      <div className="space-y-6">
        <section aria-label="Монітори цього комп’ютера" className="space-y-3">
          <h3 className="font-semibold">Монітори цього комп’ютера</h3>
          {permission === 'prompt' && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-sm">
              <span className="flex-1">
                Дозвольте браузеру бачити монітори — тоді екрани відкриватимуться на своїх місцях
                самі.
              </span>
              <Button
                size="sm"
                variant="primary"
                onClick={async () => {
                  await requestProjectorPermission();
                  await refresh();
                }}
              >
                <MonitorUp className="size-4" /> Дозволити
              </Button>
            </div>
          )}
          {(permission === 'denied' || permission === 'unsupported') && (
            <p className="text-sm text-ink-mute">
              {permission === 'denied'
                ? 'Дозвіл «Керування вікнами» відхилено: вікна екранів доведеться перетягнути на монітори вручну.'
                : 'Цей браузер не вміє сам розкладати вікна по моніторах (уміють Chrome і Edge): перетягніть вікна вручну.'}
            </p>
          )}
          {permission === 'granted' && (
            <>
              <ul className="space-y-2">
                <li className="flex items-center gap-3 rounded-lg border border-line px-3 py-2 text-sm">
                  <span className="flex-1">Цей екран</span>
                  <Badge>Пульт</Badge>
                </li>
                {choices.map((c) => (
                  <li
                    key={c.key}
                    className="flex flex-wrap items-center gap-3 rounded-lg border border-line px-3 py-2 text-sm"
                  >
                    <span className="min-w-32 flex-1">{c.label}</span>
                    {choices.length === 1 ? (
                      <Badge tone="accent">{ROLE_LABEL.audience}</Badge>
                    ) : (
                      <Select
                        value={c.role}
                        onChange={(e) => setRole(c.key, e.target.value as ScreenRole)}
                        className="h-9 w-52"
                        aria-label={`Що показує ${c.label}`}
                      >
                        {(Object.keys(ROLE_LABEL) as ScreenRole[]).map((role) => (
                          <option key={role} value={role}>
                            {ROLE_LABEL[role]}
                          </option>
                        ))}
                      </Select>
                    )}
                  </li>
                ))}
              </ul>
              <p className="text-sm text-ink-soft" data-testid="screens-summary">
                {screensSummary(choices)}
              </p>
            </>
          )}
          <div
            className="rounded-lg border border-line px-3 py-2 text-sm"
            data-testid="screens-status"
          >
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span>Екран для всіх: {STATE_LABEL[windows.display]}</span>
              {(stage || windows.stage !== 'closed') && (
                <span>Для співаків: {STATE_LABEL[windows.stage]}</span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                disabled={ready}
                onClick={() => void openDisplayWindow(team.roomCode)}
              >
                {ready
                  ? 'Усі екрани готові ✓'
                  : windows.next === 'open'
                    ? 'Далі: відкрити екран для співаків'
                    : windows.next === 'display'
                      ? 'Далі: розгорнути екран для всіх'
                      : windows.next === 'stage'
                        ? 'Далі: розгорнути екран для співаків'
                        : 'Підготувати екрани'}
              </Button>
              {!ready && (
                <span className="min-w-48 flex-1 text-xs text-ink-mute">
                  Натискайте кнопку, доки не з’явиться «готові ✓». Браузер дозволяє одну дію за
                  натискання. Після цього екрани лишаються відкритими на весь вечір.
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void openDisplayWindow(team.roomCode)}>
              <MonitorPlay className="size-4" /> Відкрити екран для всіх
            </Button>
            <Button
              onClick={() => {
                if (!openStageWindow(team.roomCode, stage?.screen))
                  toast.error(
                    'Браузер заблокував нове вікно. Дозвольте спливні вікна для цього сайту.',
                  );
              }}
            >
              <Mic2 className="size-4" /> Відкрити екран для співаків
            </Button>
          </div>
        </section>

        <section aria-label="Що бачать співаки" className="space-y-3">
          <h3 className="font-semibold">Що бачать співаки</h3>
          <p className="text-sm text-ink-mute">
            Завжди: поточні слова великим шрифтом, назва пункту, куплет чи приспів, тональність і
            темп пісні.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Switch
              checked={team.stage.showNext}
              onChange={(showNext) => setOption({ showNext })}
              label="Наступний слайд"
              disabled={!editable}
            />
            <Switch
              checked={team.stage.showNotes}
              onChange={(showNotes) => setOption({ showNotes })}
              label="Ноти й підказки"
              disabled={!editable}
            />
            <Switch
              checked={team.stage.showChords}
              onChange={(showChords) => setOption({ showChords })}
              label="Акорди над словами"
              disabled={!editable}
            />
            <Switch
              checked={team.stage.showClock}
              onChange={(showClock) => setOption({ showClock })}
              label="Годинник"
              disabled={!editable}
            />
            <label className="text-sm text-ink-soft">
              Розмір тексту: {Math.round(team.stage.textScale * 100)}%
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                defaultValue={team.stage.textScale}
                key={team.stage.textScale}
                disabled={!editable}
                onPointerUp={(e) => setOption({ textScale: Number(e.currentTarget.value) })}
                onKeyUp={(e) => setOption({ textScale: Number(e.currentTarget.value) })}
                className="mt-2 block w-full accent-accent"
                aria-label="Розмір тексту для співаків"
              />
            </label>
          </div>
          <p className="text-xs text-ink-mute">
            Ноти й підказки до кожного пункту додаються в програмі: відкрийте пункт → «Для
            співаків».
          </p>
        </section>

        <section aria-label="Інший пристрій" className="space-y-2">
          <h3 className="font-semibold">Екран для співаків на іншому пристрої</h3>
          <p className="text-sm text-ink-mute">
            Планшет, телефон чи телевізор із браузером у тій самій мережі. Вхід не потрібен.
          </p>
          {link && (
            <div className="flex flex-wrap items-center gap-4">
              <img
                src={link.qr}
                alt="QR-код екрана для співаків"
                className="size-28 rounded-lg bg-white p-1"
              />
              <code className="min-w-40 flex-1 rounded-lg bg-bg px-3 py-2 font-mono text-xs break-all text-ink-soft select-all">
                {link.url}
              </code>
            </div>
          )}
        </section>
      </div>
    </Dialog>
  );
}
