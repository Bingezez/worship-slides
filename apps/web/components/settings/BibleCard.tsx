'use client';

import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, Download, Trash2 } from 'lucide-react';
import { useEffect } from 'react';
import { JobIdZ, type BibleTranslation } from '@ws/shared';
import { Badge, Button, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useJobEvents } from '@/lib/live';
import { keys, useBibleTranslations } from '@/lib/queries';
import { toast } from '@/lib/toast';

const LANG: Record<string, string> = { uk: 'укр.', ru: 'рос.', en: 'англ.' };

/**
 * Переклади Біблії: встановлюються одним кліком (повний текст завантажується у базу —
 * далі показ працює без інтернету). Спільні для всіх команд на цьому сервері.
 */
export function BibleCard({ editable, isAdmin }: { editable: boolean; isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const translations = useBibleTranslations();
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.bible });

  // Завершення встановлення — через сокет; про всяк випадок ще й опитування, поки щось триває.
  useJobEvents({
    onImport: (p) => {
      if (p.kind !== 'bible') return;
      if (p.status === 'done') toast.success('Переклад встановлено');
      if (p.status === 'failed') toast.error(p.error ?? 'Не вдалося встановити переклад');
      void refresh();
    },
  });
  const installing = (translations.data ?? []).some((t) => t.installing);
  useEffect(() => {
    if (!installing) return;
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh стабільний
  }, [installing]);

  async function install(t: BibleTranslation) {
    try {
      await api.post('/bible/translations/install', { id: t.id }, JobIdZ);
      toast.info(`Завантажую «${t.name}» — зазвичай хвилина`);
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function remove(t: BibleTranslation) {
    try {
      await api.del(`/bible/translations/${t.id}`);
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const list = translations.data ?? [];
  const installed = list.filter((t) => t.installed);

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-mute">
        Елемент «Писання» виводить вірші на екран за посиланням (напр. «Ів 3:16-18»). Встановіть
        переклад один раз — текст зберігається локально й працює без інтернету.
      </p>
      {!translations.data ? (
        <Spinner />
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {list.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2">
              <BookOpen className="size-4 shrink-0 text-ink-mute" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">
                  {t.name} <span className="text-xs text-ink-mute">{LANG[t.language] ?? t.language}</span>
                </div>
                {t.installed && (
                  <div className="text-xs text-ink-mute">
                    {t.verses.toLocaleString('uk-UA')} віршів
                  </div>
                )}
              </div>
              {t.installing ? (
                <Badge tone="warn">
                  <Spinner className="size-3" /> встановлюється
                </Badge>
              ) : t.installed ? (
                <>
                  <Badge tone="ok">Встановлено</Badge>
                  {isAdmin && installed.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-8 px-0 hover:text-danger"
                      onClick={() => remove(t)}
                      aria-label={`Видалити переклад ${t.name}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </>
              ) : (
                editable && (
                  <Button size="sm" onClick={() => install(t)}>
                    <Download className="size-4" /> Встановити
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-ink-mute">
        Джерело текстів — відкриті дампи bolls.life. Переклади захищені авторським правом
        (Турконяк, Хоменко, сучасні) використовуйте відповідно до правил вашої громади.
      </p>
    </div>
  );
}
