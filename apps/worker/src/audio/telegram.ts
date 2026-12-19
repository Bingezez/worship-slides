// Бот Telegram: надіслане або переслане йому аудіо потрапляє в медіатеку команди.
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { audioSource, telegramLinkKey } from '@ws/shared';
import { log, type Ctx } from '../context';
import { userMessage, UserError } from '../errors';
import { AUDIO_EXT, saveAudio } from './library';
import { fetchAudio } from './source';

/** Обмеження Telegram для ботів. */
const BOT_MAX_BYTES = 20 * 1024 * 1024;
/** Стільки бот може надіслати в чат. */
const SEND_MAX_BYTES = 50 * 1024 * 1024;
const MAX_QUEUED = 5;

/** Перше посилання на відео YouTube у тексті повідомлення. */
export function youtubeLink(text: string | undefined): string | null {
  return (text ?? '').split(/\s+/).find((word) => audioSource(word)) ?? null;
}

type TgFile = { file_id: string; file_size?: number; file_name?: string; mime_type?: string };
export type TgMessage = {
  chat: { id: number };
  text?: string;
  caption?: string;
  audio?: TgFile & { title?: string; performer?: string };
  voice?: TgFile;
  document?: TgFile;
};

const EXT_BY_MIME: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/ogg': '.ogg',
};

/** Аудіо з повідомлення: що скачати, з яким розширенням і під якою назвою. */
export function audioOf(m: TgMessage): { file: TgFile; ext: string; name: string } | null {
  const file = m.audio ?? m.voice ?? m.document;
  if (!file) return null;
  const own = path.extname(file.file_name ?? '').toLowerCase();
  const ext = AUDIO_EXT.has(own)
    ? own
    : m.voice
      ? '.ogg'
      : (EXT_BY_MIME[file.mime_type ?? ''] ?? '');
  if (!ext) return null;
  const tagged = [m.audio?.performer, m.audio?.title].filter(Boolean).join(' — ');
  const name =
    tagged ||
    path.basename(file.file_name ?? '', path.extname(file.file_name ?? '')) ||
    m.caption ||
    'Аудіо з Telegram';
  return { file, ext, name };
}

export class TelegramBot {
  private stopped = false;
  private readonly abort = new AbortController();
  /** Завантаження йдуть по одному й не затримують інші повідомлення. */
  private downloads: Promise<void> = Promise.resolve();
  private queued = 0;

  constructor(
    private readonly ctx: Ctx,
    private readonly token: string,
    private readonly origin = 'https://api.telegram.org',
  ) {}

  private async call<T>(method: string, body: object): Promise<T> {
    const res = await fetch(`${this.origin}/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: this.abort.signal,
    });
    const data = (await res.json()) as { ok: boolean; result: T; description?: string };
    if (!data.ok) throw new Error(`Telegram ${method}: ${data.description ?? res.status}`);
    return data.result;
  }

  async start(): Promise<void> {
    let offset = 0;
    while (!this.stopped) {
      try {
        const updates = await this.call<Array<{ update_id: number; message?: TgMessage }>>(
          'getUpdates',
          { offset, timeout: 25, allowed_updates: ['message'] },
        );
        for (const update of updates) {
          offset = update.update_id + 1;
          if (update.message) await this.handle(update.message);
        }
      } catch (err) {
        if (this.stopped) return;
        // Текст помилки fetch може містити адресу з токеном — пишемо лише повідомлення без неї.
        log.warn('Telegram:', String((err as Error).message).replaceAll(this.token, '***'));
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }

  stop(): void {
    this.stopped = true;
    this.abort.abort();
  }

  /** Чекає, доки завершаться розпочаті завантаження. */
  idle(): Promise<void> {
    return this.downloads;
  }

  /** YouTube → медіатека команди + файл у чат. */
  private async fromYoutube(
    chatId: number,
    teamId: string,
    url: string,
    reply: (text: string) => Promise<unknown>,
  ): Promise<void> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ws-tg-'));
    try {
      const { file, title } = await fetchAudio(this.ctx, url, dir);
      const saved = await saveAudio(this.ctx, teamId, file, title);
      const tooBig = (await stat(file)).size > SEND_MAX_BYTES;
      const sent = !tooBig && (await this.sendAudio(chatId, file, saved.name));
      await reply(
        sent
          ? `Додано в медіатеку: ${saved.name}`
          : `Додано в медіатеку: ${saved.name}. У чат файл не надіслано${tooBig ? ': він більший за 50 МБ' : ''}.`,
      );
    } catch (err) {
      log.warn('Telegram:', String((err as Error).message).replaceAll(this.token, '***'));
      await reply(userMessage(err, 'Не вдалося взяти аудіо. Спробуйте ще раз.'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  private async sendAudio(chatId: number, file: string, title: string): Promise<boolean> {
    try {
      const form = new FormData();
      form.set('chat_id', String(chatId));
      form.set('title', title);
      form.set('audio', new Blob([await readFile(file)], { type: 'audio/mp4' }), 'audio.m4a');
      const res = await fetch(`${this.origin}/bot${this.token}/sendAudio`, {
        method: 'POST',
        body: form,
        signal: this.abort.signal,
      });
      return ((await res.json()) as { ok: boolean }).ok;
    } catch {
      return false;
    }
  }

  async handle(m: TgMessage): Promise<void> {
    const chatId = String(m.chat.id);
    const reply = (text: string) =>
      this.call('sendMessage', { chat_id: m.chat.id, text }).catch(() => undefined);
    const code = /^\/start\s+([A-Za-z0-9]{6,32})$/.exec(m.text?.trim() ?? '')?.[1];
    if (code) {
      const teamId = await this.ctx.redis.getdel(telegramLinkKey(code));
      if (!teamId)
        return void (await reply('Код недійсний або застарів. Візьміть новий у налаштуваннях.'));
      await this.ctx.prisma.telegramChat.upsert({
        where: { chatId },
        create: { chatId, teamId },
        update: { teamId },
      });
      return void (await reply(
        'Готово! Надсилайте або пересилайте сюди аудіо — воно з’явиться в медіатеці.',
      ));
    }
    const link = await this.ctx.prisma.telegramChat.findUnique({ where: { chatId } });
    if (!link)
      return void (await reply('Спершу підключіть чат: «Налаштування» → «Аудіо з Telegram».'));
    const youtube = youtubeLink(m.text ?? m.caption);
    if (youtube && !audioOf(m)) {
      if (this.queued >= MAX_QUEUED)
        return void (await reply(
          'Забагато завантажень одразу. Зачекайте, доки завершаться попередні.',
        ));
      this.queued++;
      await reply('Завантажую аудіо…');
      this.downloads = this.downloads
        .then(() => this.fromYoutube(m.chat.id, link.teamId, youtube, reply))
        .finally(() => this.queued--);
      return;
    }
    const audio = audioOf(m);
    if (!audio)
      return void (await reply(
        'Надішліть аудіо (MP3, M4A, WAV, OGG) або посилання на YouTube чи Spotify.',
      ));

    const dir = await mkdtemp(path.join(os.tmpdir(), 'ws-tg-'));
    try {
      if ((audio.file.file_size ?? 0) > BOT_MAX_BYTES)
        throw new UserError(
          'Telegram дає ботам файли лише до 20 МБ. Завантажте цей файл на сайті.',
        );
      const info = await this.call<{ file_path: string }>('getFile', {
        file_id: audio.file.file_id,
      });
      const res = await fetch(`${this.origin}/file/bot${this.token}/${info.file_path}`, {
        signal: this.abort.signal,
      });
      if (!res.ok) throw new Error(`getFile ${res.status}`);
      const file = path.join(dir, `audio${audio.ext}`);
      await writeFile(file, Buffer.from(await res.arrayBuffer()));
      const saved = await saveAudio(this.ctx, link.teamId, file, audio.name);
      await reply(`Додано в медіатеку: ${saved.name}`);
    } catch (err) {
      log.warn('Telegram:', String((err as Error).message).replaceAll(this.token, '***'));
      await reply(userMessage(err, 'Не вдалося додати файл. Спробуйте ще раз.'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
