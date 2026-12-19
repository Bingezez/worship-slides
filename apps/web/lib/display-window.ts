import { rememberWindow, screenState, setPendingOpen } from './screen-registry';
import { toast } from './toast';

type ScreenInfo = {
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  isPrimary?: boolean;
  label?: string;
};
type ScreenDetails = { currentScreen: ScreenInfo; screens: ScreenInfo[] };
type WindowWithScreens = Window & { getScreenDetails?: () => Promise<ScreenDetails> };

const WINDOW_NAME = 'worship-slides-display';
const STAGE_WINDOW_NAME = 'worship-slides-stage';
const ROLES_KEY = 'ws:screen-roles';

/** Що показує додатковий монітор: слова для всіх, екран для співаків або нічого. */
export type ScreenRole = 'audience' | 'stage' | 'off';
export type ScreenChoice = { key: string; label: string; role: ScreenRole; screen: ScreenInfo };

export const screenKey = (s: ScreenInfo): string =>
  `${s.label ?? ''}|${s.availWidth}x${s.availHeight}|${s.availLeft},${s.availTop}`;

const TV_LABEL = /(^|[^a-zа-яіїє])tv([^a-zа-яіїє]|$)|телевіз|television/i;
const PROJECTOR_LABEL = /optoma|epson|benq|viewsonic|acer|xgimi|projector|проектор|проєктор/i;

/**
 * Розподіл додаткових моніторів (усі, крім того, де пульт).
 * Один монітор — завжди слова для всіх. Два й більше: перший — для всіх, другий — для співаків,
 * якщо користувач не вибрав інакше. Для всіх і для співаків — щонайбільше по одному.
 */
export function planScreens(
  others: ScreenInfo[],
  saved: Record<string, ScreenRole> = {},
): ScreenChoice[] {
  const sorted = [...others].sort((a, b) => a.availLeft - b.availLeft || a.availTop - b.availTop);
  const label = (s: ScreenInfo, i: number) =>
    `${s.label || `Екран ${i + 2}`} · ${s.availWidth}×${s.availHeight}`;
  if (sorted.length === 1)
    return [
      {
        key: screenKey(sorted[0]!),
        label: label(sorted[0]!, 0),
        role: 'audience',
        screen: sorted[0]!,
      },
    ];
  const known = sorted.some((s) => saved[screenKey(s)]);
  // Поки користувач не вибрав сам: телевізор — співакам, проектор — усім, решта зліва направо.
  const tv = sorted.findIndex((s) => TV_LABEL.test(s.label ?? ''));
  const projector = sorted.findIndex((s, i) => i !== tv && PROJECTOR_LABEL.test(s.label ?? ''));
  const audienceAt = projector !== -1 ? projector : tv === 0 ? 1 : 0;
  const stageAt = tv !== -1 ? tv : sorted.findIndex((_, i) => i !== audienceAt);
  const taken = new Set<ScreenRole>();
  const choices = sorted.map((screen, i): ScreenChoice => {
    const key = screenKey(screen);
    let role: ScreenRole = known
      ? (saved[key] ?? 'off')
      : i === audienceAt
        ? 'audience'
        : i === stageAt
          ? 'stage'
          : 'off';
    if (role !== 'off' && taken.has(role)) role = 'off';
    taken.add(role);
    return { key, label: label(screen, i), role, screen };
  });
  // слова для всіх мають бути завжди: беремо перший вільний монітор
  if (!taken.has('audience')) {
    const free = choices.find((c) => c.role === 'off');
    if (free) free.role = 'audience';
  }
  return choices;
}

export function savedScreenRoles(): Record<string, ScreenRole> {
  try {
    return JSON.parse(localStorage.getItem(ROLES_KEY) ?? '{}') as Record<string, ScreenRole>;
  } catch {
    return {};
  }
}

/** Запам'ятати вибір для цього комп'ютера (монітори в кожного свої). */
export function saveScreenRoles(choices: ScreenChoice[]): void {
  try {
    localStorage.setItem(
      ROLES_KEY,
      JSON.stringify(Object.fromEntries(choices.map((c) => [c.key, c.role]))),
    );
  } catch {
    // сховище недоступне
  }
}

/** Монітори цього комп'ютера та їхні ролі. Без дозволу — порожній список. */
export async function detectScreens(): Promise<{
  permission: ProjectorPermission;
  choices: ScreenChoice[];
}> {
  const permission = await windowManagementPermission();
  if (permission !== 'granted') return { permission, choices: [] };
  try {
    const details = await (window as WindowWithScreens).getScreenDetails!.call(window);
    // Знімок чисел, а не «живі» об'єкти браузера: ті з часом можуть віддавати нулі,
    // і вікно відкрилося б не на тому моніторі.
    const others = details.screens
      .filter((s) => s !== details.currentScreen)
      .map((s): ScreenInfo => ({
        availLeft: s.availLeft,
        availTop: s.availTop,
        availWidth: s.availWidth,
        availHeight: s.availHeight,
        isPrimary: s.isPrimary,
        label: s.label,
      }));
    return { permission, choices: planScreens(others, savedScreenRoles()) };
  } catch {
    return { permission, choices: [] };
  }
}

/**
 * На якому моніторі вікну екрана розгорнутись: той, чиї координати передано в адресі (sx, sy).
 * null — розгортатись там, де вікно вже є.
 */
export async function fullscreenTarget(fallbackToOther: boolean): Promise<ScreenInfo | null> {
  if ((await windowManagementPermission()) !== 'granted') return null;
  try {
    const details = await (window as WindowWithScreens).getScreenDetails!.call(window);
    const query = new URLSearchParams(window.location.search);
    if (query.has('sx') && query.has('sy')) {
      const target = details.screens.find(
        (s) => s.availLeft === Number(query.get('sx')) && s.availTop === Number(query.get('sy')),
      );
      return target && target !== details.currentScreen ? target : null;
    }
    if (!fallbackToOther) return null;
    return details.screens.find((s) => s !== details.currentScreen) ?? null;
  } catch {
    return null;
  }
}

const at = (area: ScreenInfo) => `&sx=${area.availLeft}&sy=${area.availTop}`;

/**
 * Екран для співаків. З монітором — на весь екран на ньому; без — звичайне вікно, яке можна
 * перетягнути куди треба. Викликати з обробника кліку. false — браузер заблокував вікно.
 */
export function openStageWindow(roomCode: string, screen?: ScreenInfo): boolean {
  const opened = screen
    ? window.open(
        `/stage/${roomCode}?fs=1${at(screen)}`,
        STAGE_WINDOW_NAME,
        ['popup', ...geometry(screen)].join(','),
      )
    : window.open(`/stage/${roomCode}`, STAGE_WINDOW_NAME, 'popup,width=1280,height=720');
  if (opened) rememberWindow('stage', opened);
  return Boolean(opened);
}

export type ProjectorPermission = 'granted' | 'prompt' | 'denied' | 'unsupported';

/** Браузер уміє бачити кілька екранів (Chrome, Edge). */
export function supportsScreens(): boolean {
  return typeof window !== 'undefined' && Boolean((window as WindowWithScreens).getScreenDetails);
}

/** До комп'ютера підключено більше одного екрана (без дозволу — лише факт). */
export function hasSecondScreen(): boolean {
  return (window.screen as Screen & { isExtended?: boolean }).isExtended === true;
}

/** Стан дозволу «керувати вікнами на всіх екранах» (без показу запиту). */
export async function windowManagementPermission(): Promise<ProjectorPermission> {
  if (!supportsScreens()) return 'unsupported';
  try {
    const status = await navigator.permissions.query({
      name: 'window-management' as PermissionName,
    });
    return status.state;
  } catch {
    return 'unsupported';
  }
}

/**
 * Показує запит дозволу (лише з обробника кліку) і повертає новий стан.
 * Після «Дозволити» показ завжди відкривається одразу на проекторі на весь екран.
 */
export async function requestProjectorPermission(): Promise<ProjectorPermission> {
  if (!supportsScreens()) return 'unsupported';
  try {
    await (window as WindowWithScreens).getScreenDetails!.call(window);
  } catch {
    // відмова або запит без кліку — стан нижче
  }
  return windowManagementPermission();
}

/**
 * Другий монітор (проектор). Запит дозволу не показується: якщо його ще не надано,
 * повертається null.
 */
export async function projectorScreen(): Promise<{ target: ScreenInfo; isOther: boolean } | null> {
  if ((await windowManagementPermission()) !== 'granted') return null;
  try {
    const details = await (window as WindowWithScreens).getScreenDetails!.call(window);
    const other = details.screens.find((s) => s !== details.currentScreen);
    return { target: other ?? details.currentScreen, isOther: Boolean(other) };
  } catch {
    return null;
  }
}

let warmed: string | null = null;
/**
 * Прогріває маршрут екрана: нове вікно успадковує «клік» лише на кілька секунд, і
 * сторінка має встигнути завантажитись і розгорнутись (у dev-режимі перша компіляція довга).
 */
export function warmDisplayRoute(roomCode: string): void {
  if (typeof window === 'undefined' || warmed === roomCode) return;
  warmed = roomCode;
  for (const page of ['display', 'stage'])
    void fetch(`/${page}/${roomCode}?fs=1`, { credentials: 'omit', cache: 'no-store' }).catch(
      () => undefined,
    );
}

function geometry(area: ScreenInfo): string[] {
  return [
    `left=${area.availLeft}`,
    `top=${area.availTop}`,
    `width=${area.availWidth}`,
    `height=${area.availHeight}`,
  ];
}

/**
 * Відкриває екран проектора як у PowerPoint: одразу на весь екран, без рамок, на другому
 * моніторі. Браузер передає новому вікну «клік» користувача, тож сторінка екрана (?fs=1)
 * сама розгортається на весь екран, щойно завантажиться; з дозволом «керувати вікнами»
 * вікно відкривається на проекторі, без нього — на поточному екрані.
 * Викликати лише з обробника кліку.
 */
export async function openDisplayWindow(roomCode: string): Promise<void> {
  const { permission, choices } = await detectScreens();
  const audience = choices.find((c) => c.role === 'audience')?.screen;
  const stage = choices.find((c) => c.role === 'stage')?.screen;
  /** Екран для співаків: якщо браузер заблокує друге вікно — відкриємо з наступного натискання. */
  const openStage = () => {
    if (!stage || screenState('stage') !== 'closed') return;
    if (openStageWindow(roomCode, stage)) return setPendingOpen(null);
    setPendingOpen(() => openStageWindow(roomCode, stage));
    toast.info(
      'Екран для співаків відкриється з наступного натискання. Щоб відкривався одразу — дозвольте спливні вікна для цього сайту (значок у рядку адреси).',
    );
  };
  // Вікно для всіх уже відкрите — не чіпаємо його (перезавантаження зняло б повний екран).
  if (screenState('display') !== 'closed') return openStage();
  const area = audience ?? {
    availLeft: window.screenX,
    availTop: window.screenY,
    availWidth: window.screen.availWidth,
    availHeight: window.screen.availHeight,
  };

  // Перший раз із двома екранами: запит дозволу і вікно — з одного кліку. Запит «клік» не
  // з'їдає, а window.open — з'їдає, тому спершу запит.
  const asking = permission === 'prompt' && hasSecondScreen();
  const permissionRequest = asking
    ? (window as WindowWithScreens).getScreenDetails!.call(window)
    : null;

  const url = `/display/${roomCode}?fs=1${audience ? at(audience) : ''}`;
  const opened = window.open(url, WINDOW_NAME, ['popup', ...geometry(area)].join(','));
  if (opened) rememberWindow('display', opened);
  if (opened) openStage();
  if (!opened) {
    toast.error('Браузер заблокував нове вікно. Дозвольте спливні вікна для цього сайту.');
    return;
  }
  // Фокус лишаємо пульту; якщо браузер не дозволить — екран перешле клавіші клікера сам.
  setTimeout(() => window.focus(), 300);

  if (permissionRequest) {
    toast.info(
      'Натисніть «Дозволити» у запиті браузера — тоді показ завжди відкриватиметься одразу на проекторі.',
    );
    permissionRequest
      .then((details) => {
        const other = details.screens.find((s) => s !== details.currentScreen);
        if (!other || opened.closed) return;
        // Дозвіл є: переносимо вже відкрите вікно на проектор; розгорнеться за кліком у ньому.
        opened.moveTo(other.availLeft, other.availTop);
        opened.resizeTo(other.availWidth, other.availHeight);
        toast.success('Готово. Клацніть по вікну екрана на проекторі — воно розгорнеться.');
      })
      .catch(() => undefined);
  } else if (permission === 'denied' && hasSecondScreen()) {
    toast.info(
      'Щоб екран сам відкривався на проекторі, дозвольте «Керування вікнами» у налаштуваннях сайту (замок біля адреси).',
    );
  }
}
