'use client';

import { MonitorUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button } from '@/components/ui';
import {
  requestProjectorPermission,
  windowManagementPermission,
  type ProjectorPermission,
} from '@/lib/display-window';
import { toast } from '@/lib/toast';

/**
 * Одноразове налаштування проектора: дозвіл «керувати вікнами на всіх екранах», після якого
 * «Почати показ» відкриває екран на другому моніторі одразу на весь екран, без кліків.
 * banner — короткий рядок біля «Почати показ» (лише поки дозволу немає); card — у Налаштуваннях.
 */
export function ProjectorSetup({ variant }: { variant: 'banner' | 'card' }) {
  const [state, setState] = useState<ProjectorPermission | null>(null);
  useEffect(() => {
    void windowManagementPermission().then(setState);
  }, []);

  async function allow() {
    const next = await requestProjectorPermission();
    setState(next);
    if (next === 'granted') {
      toast.success('Готово: показ відкриватиметься на проекторі одразу на весь екран.');
    } else if (next === 'denied') {
      toast.error('Дозвіл відхилено. Його можна увімкнути в налаштуваннях сайту (замок біля адреси).');
    }
  }

  if (state === null) return null;

  if (variant === 'banner') {
    if (state !== 'prompt') return null;
    return (
      <div
        role="note"
        className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-accent/30 bg-accent/10 px-4 py-2.5 text-sm"
      >
        <MonitorUp className="size-4 shrink-0 text-accent" aria-hidden />
        <span className="min-w-48 flex-1">
          Щоб показ одразу відкривався на проекторі на весь екран, дозвольте браузеру бачити
          екрани — один раз.
        </span>
        <Button size="sm" variant="primary" onClick={allow}>
          Дозволити
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {state === 'granted' && (
        <>
          <Badge tone="ok">Налаштовано</Badge>
          <p className="text-sm text-ink-mute">
            «Почати показ» відкриває екран на другому моніторі одразу на весь екран. У вікні
            екрана Esc згортає його, F — розгортає знову; клавіші клікера працюють, навіть коли
            фокус у вікні екрана.
          </p>
        </>
      )}
      {state === 'prompt' && (
        <>
          <p className="text-sm text-ink-mute">
            Дозвольте браузеру бачити всі екрани — тоді показ відкриватиметься на проекторі одразу
            на весь екран, без зайвих кліків. Запит з'явиться один раз.
          </p>
          <Button variant="primary" onClick={allow}>
            <MonitorUp className="size-4" /> Дозволити
          </Button>
        </>
      )}
      {state === 'denied' && (
        <>
          <Badge tone="warn">Дозвіл відхилено</Badge>
          <p className="text-sm text-ink-mute">
            Клацніть замок біля адреси сайту → «Налаштування сайту» → «Керування вікнами» →
            «Дозволити», потім перезавантажте сторінку.
          </p>
        </>
      )}
      {state === 'unsupported' && (
        <>
          <Badge tone="warn">Браузер не підтримує</Badge>
          <p className="text-sm text-ink-mute">
            Відкривати екран на другому моніторі самі вміють лише Google Chrome і Microsoft Edge.
            В інших браузерах вікно екрана треба перетягнути на проектор і клацнути по ньому.
          </p>
        </>
      )}
      <p className="text-xs text-ink-mute">
        На Mac має бути ввімкнено «Монітори мають окремі Spaces» (Системні налаштування → Робочі
        столи та Dock) — так за замовчуванням; інакше повноекранне вікно затемнює інші екрани.
      </p>
    </div>
  );
}
