import { chmod, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../context';
import { isAudioHead, pcmPeaks } from '../library';
import { audioOf, TelegramBot, youtubeLink } from '../telegram';
import { spotifyTrackInfo } from '../source';
import { downloadYoutube, searchQuery, ytDlpArgs } from '../youtube';

describe('YouTube', () => {
  it('адреса лише з id і після «--»', () => {
    const args = ytDlpArgs('dQw4w9WgXcQ', '/tmp/x');
    expect(args.slice(-2)).toEqual(['--', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ']);
  });
  it('без yt-dlp пояснює, що встановити; чужі адреси відхиляє', async () => {
    await expect(
      downloadYoutube('/nope/yt-dlp', 'https://youtu.be/dQw4w9WgXcQ', '/tmp'),
    ).rejects.toThrow('brew install yt-dlp');
    await expect(downloadYoutube('x', 'http://127.0.0.1/', '/tmp')).rejects.toThrow('не посилання');
  });
});

it('pcmPeaks нормалізує', () => {
  const pcm = Buffer.alloc(800);
  for (let i = 0; i < 400; i++) pcm.writeInt16LE(i < 200 ? 100 : -1000, i * 2);
  expect(pcmPeaks(pcm, 2)).toEqual([0.1, 1]);
});

describe('Telegram', () => {
  it('audioOf: музика, голосове, документ, не аудіо', () => {
    const chat = { id: 1 };
    const f = { file_id: 'f' };
    expect(
      audioOf({ chat, audio: { ...f, mime_type: 'audio/mpeg', performer: 'А', title: 'Б' } }),
    ).toMatchObject({ ext: '.mp3', name: 'А — Б' });
    expect(audioOf({ chat, voice: f })).toMatchObject({ ext: '.ogg' });
    expect(audioOf({ chat, document: { ...f, file_name: 'Мінус.wav' } })).toMatchObject({
      ext: '.wav',
      name: 'Мінус',
    });
    expect(audioOf({ chat, document: { ...f, file_name: 'a.pdf' } })).toBeNull();
  });

  it('непідключений чат нічого не додає; код підключає один раз; аудіо зберігається', async () => {
    const replies: string[] = [];
    const chats = new Map<string, string>();
    const codes = new Map([['telegram:link:ABC123', 'team1']]);
    const created: Array<{ teamId: string; name: string }> = [];
    const ctx = {
      redis: {
        getdel: async (k: string) => {
          const v = codes.get(k) ?? null;
          codes.delete(k);
          return v;
        },
      },
      storage: { put: async () => undefined },
      prisma: {
        telegramChat: {
          findUnique: async ({ where }: { where: { chatId: string } }) =>
            chats.has(where.chatId) ? { teamId: chats.get(where.chatId) } : null,
          upsert: async ({ create }: { create: { chatId: string; teamId: string } }) =>
            chats.set(create.chatId, create.teamId),
        },
        media: {
          create: async ({ data }: { data: { teamId: string; name: string } }) => {
            created.push(data);
            return { id: 'm', name: data.name };
          },
        },
      },
    } as unknown as Ctx;
    vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
      if (url.includes('/file/')) return new Response(Buffer.from('ID3\x03\0\0\0\0\0\0\0\0'));
      if (url.endsWith('/sendMessage')) replies.push(JSON.parse(init!.body!).text);
      return Response.json({ ok: true, result: { file_path: 'music/a.mp3' } });
    });
    const bot = new TelegramBot(ctx, 'T');
    const chat = { id: 7 };
    const audio = { file_id: 'f', mime_type: 'audio/mpeg', title: 'Пісня' };
    await bot.handle({ chat, audio });
    expect(created).toHaveLength(0);
    await bot.handle({ chat, text: '/start ABC123' });
    await bot.handle({ chat: { id: 8 }, text: '/start ABC123' });
    expect(chats).toEqual(new Map([['7', 'team1']]));
    await bot.handle({ chat, audio });
    expect(created[0]).toMatchObject({ teamId: 'team1', name: 'Пісня' });
    await bot.handle({ chat, audio: { ...audio, file_size: 30e6 } });
    expect(created).toHaveLength(1);
    expect(replies.at(-1)).toContain('20 МБ');
    vi.unstubAllGlobals();
  });
});

it('посилання YouTube боту: файл у медіатеку і в чат; помилка не зупиняє бота', async () => {
  const url = 'https://www.youtube.com/watch?v=6q-GmrYOHL4&t=1566s';
  expect(youtubeLink(`Ось: ${url}`)).toBe(url);
  expect(youtubeLink('https://example.com')).toBeNull();

  // Замість yt-dlp — скрипт, що створює файл там, де просить -o.
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ws-fake-'));
  const fake = path.join(dir, 'fake.mjs');
  await writeFile(
    fake,
    `#!${process.execPath}\nimport fs from 'node:fs';const a=process.argv;` +
      `fs.writeFileSync(a[a.indexOf('-o')+1].replace('%(ext)s','m4a'),Buffer.from([0,0,0,32,102,116,121,112,77,52,65,32]));console.log('Назва');`,
  );
  await chmod(fake, 0o755);
  const replies: string[] = [];
  let sent = 0;
  const create = vi.fn(async ({ data }: { data: { name: string } }) => ({
    id: 'm',
    name: data.name,
  }));
  const env = { YTDLP_PATH: fake };
  const ctx = {
    env,
    storage: { put: async () => undefined },
    prisma: {
      telegramChat: { findUnique: async () => ({ teamId: 't' }) },
      media: { create },
    },
  } as unknown as Ctx;
  vi.stubGlobal('fetch', async (target: string, init?: { body?: string }) => {
    if (target.endsWith('/sendAudio')) sent++;
    else replies.push(JSON.parse(init!.body!).text);
    return Response.json({ ok: true, result: {} });
  });
  const bot = new TelegramBot(ctx, 'T');
  await bot.handle({ chat: { id: 1 }, text: url });
  await bot.idle();
  expect(create).toHaveBeenCalledOnce();
  expect(sent).toBe(1);
  expect(replies.at(-1)).toBe('Додано в медіатеку: Назва');

  env.YTDLP_PATH = '/nope/yt-dlp';
  await bot.handle({ chat: { id: 1 }, text: url });
  await bot.idle();
  expect(replies.at(-1)).toContain('brew install yt-dlp');
  vi.unstubAllGlobals();
});

it('Spotify: назва й виконавець зі сторінки; пошуковий запит без небезпечних знаків', () => {
  const html =
    '<meta property="og:title" content="Добрий завжди"/><meta property="og:description" content="Гурт &amp; Друзі · Альбом · Song · 2024"/>';
  expect(spotifyTrackInfo(html)).toEqual({ title: 'Добрий завжди', artist: 'Гурт & Друзі' });
  expect(searchQuery('Гурт — Добрий завжди; rm -rf / --exec')).toBe(
    'ytsearch1:Гурт Добрий завжди rm -rf --exec audio',
  );
});

it('файл має бути справжнім аудіо, а не плейлистом із таким розширенням', () => {
  expect(isAudioHead(Buffer.from('ID3\x03\0\0\0\0\0\0\0\0'), '.mp3')).toBe(true);
  expect(isAudioHead(Buffer.from('#EXTM3U\nhttp'), '.mp3')).toBe(false);
  expect(isAudioHead(Buffer.from('OggS\0\x02\0\0\0\0\0\0'), '.ogg')).toBe(true);
  expect(isAudioHead(Buffer.from('ffconcat ver'), '.wav')).toBe(false);
});
