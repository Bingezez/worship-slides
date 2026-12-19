'use client';

/**
 * Налаштування стартового слайда й логотипа в одному місці: живе прев'ю, перемикач,
 * текст, логотип (вибрати / змінити / прибрати). Зміни застосовуються одразу —
 * у тому числі на екрані, якщо показ уже йде.
 */
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ImagePlus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FALLBACK_THEME, TeamZ, type Media, type TeamUpdate } from '@ws/shared';
import { LogoPicker } from '@/components/media/LogoPicker';
import { MediaPicker } from '@/components/media/MediaPicker';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import { Button, Input, Switch } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { canEdit } from '@/lib/auth';
import { keys, useMe, useThemes } from '@/lib/queries';
import { toast } from '@/lib/toast';

type Props = {
  /** Назва служіння для прев'ю (на сторінці налаштувань — приклад). */
  setlistName?: string;
};

export function StartSlideCard({ setlistName = 'Недільне служіння' }: Props) {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const themes = useThemes();
  const [text, setText] = useState('');
  const [picker, setPicker] = useState(false);
  const [staticPicker, setStaticPicker] = useState(false);
  const team = me?.team;

  useEffect(() => setText(team?.startSlideText ?? ''), [team?.startSlideText]);
  if (!me || !team) return null;

  const editable = canEdit(me.role);
  const theme = themes.data?.find((t) => t.id === team.defaultThemeId) ?? FALLBACK_THEME;
  const custom = text.trim();
  const dirty = custom !== (team.startSlideText ?? '');

  async function update(patch: TeamUpdate) {
    try {
      const saved = await api.patch('/team', patch, TeamZ);
      queryClient.setQueryData(keys.me, { ...me!, team: saved });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }
  const saveText = () => dirty && update({ startSlideText: custom || null });
  const staticIds = () => team!.startSlideMedia.map((m) => m.id);
  const removeStatic = (id: string) =>
    update({ startSlideMediaIds: staticIds().filter((m) => m !== id) });
  const moveStatic = (index: number, delta: -1 | 1) => {
    const ids = staticIds();
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    void update({ startSlideMediaIds: ids });
  };

  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <div className={team.startSlide ? '' : 'opacity-40'}>
        <div className="overflow-hidden rounded-lg border border-line">
          <SlideRenderer
            mode="thumb"
            theme={theme}
            slide={{
              kind: 'title',
              title: custom || setlistName,
              subtitle: custom ? setlistName : team.name,
              logoUrl: team.logoUrl,
            }}
          />
        </div>
      </div>

      <div className="space-y-3">
        <Switch
          checked={team.startSlide}
          disabled={!editable}
          onChange={(startSlide) => update({ startSlide })}
          label="Починати показ зі стартового слайда"
        />

        <div>
          <span className="mb-1.5 block text-sm font-medium text-ink-soft">Текст</span>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Input
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={saveText}
                onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), undefined)}
                placeholder={`${setlistName} (назва служіння)`}
                disabled={!editable}
                maxLength={200}
                className="pr-9"
                aria-label="Текст стартового слайда"
              />
              {text && editable && (
                <button
                  type="button"
                  onClick={() => {
                    setText('');
                    void update({ startSlideText: null });
                  }}
                  className="absolute top-2 right-2 rounded p-1 text-ink-mute hover:bg-raised hover:text-ink"
                  aria-label="Прибрати текст"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          </div>
          <p className="mt-1 text-xs text-ink-mute">
            Порожньо — показується назва служіння і назва церкви. Зберігається автоматично.
          </p>
        </div>

        <div>
          <span className="mb-1.5 block text-sm font-medium text-ink-soft">Логотип</span>
          <div className="flex flex-wrap items-center gap-2">
            {team.logoUrl && (
              <span className="flex h-10 w-16 items-center justify-center overflow-hidden rounded-md border border-line bg-black">
                <img
                  src={team.logoUrl}
                  alt="Логотип"
                  className="max-h-full max-w-full object-contain"
                />
              </span>
            )}
            {editable && (
              <>
                <Button size="sm" onClick={() => setPicker(true)}>
                  <ImagePlus className="size-4" /> {team.logoUrl ? 'Змінити' : 'Додати логотип'}
                </Button>
                {team.logoUrl && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="hover:text-danger"
                    onClick={() => update({ logoMediaId: null })}
                  >
                    <Trash2 className="size-4" /> Прибрати
                  </Button>
                )}
              </>
            )}
            {!team.logoUrl && !editable && <span className="text-sm text-ink-mute">немає</span>}
          </div>
          <p className="mt-1 text-xs text-ink-mute">
            Показується на стартовому слайді та в режимі «Лого» (клавіша L).
          </p>
        </div>

        <div>
          <span className="mb-1.5 block text-sm font-medium text-ink-soft">
            Статичні слайди після титульного
          </span>
          <p className="mb-2 text-xs text-ink-mute">
            Зображення, які показуються на початку кожного служіння одразу після титульного слайда:
            QR-код для пожертв, оголошення, афіша.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {team.startSlideMedia.map((m, i) => (
              <div
                key={m.id}
                className="group relative overflow-hidden rounded-md border border-line bg-black"
              >
                <img src={m.thumbUrl ?? m.url} alt={m.name} className="h-16 w-28 object-contain" />
                {editable && (
                  <div className="absolute inset-0 flex items-center justify-center gap-1 bg-black/70 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      disabled={i === 0}
                      onClick={() => moveStatic(i, -1)}
                      className="rounded bg-raised p-1 text-ink disabled:opacity-30"
                      aria-label={`Пересунути «${m.name}» лівіше`}
                    >
                      <ChevronLeft className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeStatic(m.id)}
                      className="rounded bg-raised p-1 text-danger"
                      aria-label={`Прибрати слайд «${m.name}»`}
                    >
                      <X className="size-4" />
                    </button>
                    <button
                      type="button"
                      disabled={i === team.startSlideMedia.length - 1}
                      onClick={() => moveStatic(i, 1)}
                      className="rounded bg-raised p-1 text-ink disabled:opacity-30"
                      aria-label={`Пересунути «${m.name}» правіше`}
                    >
                      <ChevronRight className="size-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
            {editable && (
              <Button size="sm" onClick={() => setStaticPicker(true)}>
                <ImagePlus className="size-4" /> Додати слайд
              </Button>
            )}
            {team.startSlideMedia.length === 0 && !editable && (
              <span className="text-sm text-ink-mute">немає</span>
            )}
          </div>
        </div>
      </div>

      <MediaPicker
        open={staticPicker}
        onOpenChange={setStaticPicker}
        imagesOnly
        title="Статичний слайд"
        clearLabel="Скасувати"
        onPick={(media: Media | null) => {
          if (media)
            void update({
              startSlideMediaIds: [...team.startSlideMedia.map((m) => m.id), media.id],
            });
        }}
      />
      <LogoPicker
        open={picker}
        onOpenChange={setPicker}
        selectedId={team.logoMediaId}
        onPick={(media: Media | null) => update({ logoMediaId: media?.id ?? null })}
      />
    </div>
  );
}
