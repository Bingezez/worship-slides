#!/usr/bin/env node
// Локальні PostgreSQL і Redis без Docker (для розробки).
// PostgreSQL зберігає дані в .data/postgres; Redis — лише в пам'яті (стан показу і кеш).
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { RedisMemoryServer } from 'redis-memory-server';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readEnv() {
  const file = path.join(root, '.env');
  const env = {};
  if (!existsSync(file)) return env;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/\s+#.*$/, '').replace(/^["']|["']$/g, '');
  }
  return env;
}

const env = { ...readEnv(), ...process.env };
const db = new URL(env.DATABASE_URL ?? 'postgresql://slides:slides@localhost:5432/slides');
const redisUrl = new URL(env.REDIS_URL ?? 'redis://localhost:6379');
const dbName = db.pathname.slice(1) || 'slides';
const dataDir = path.join(root, '.data', 'postgres');
mkdirSync(path.dirname(dataDir), { recursive: true });

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: decodeURIComponent(db.username || 'slides'),
  password: decodeURIComponent(db.password || 'slides'),
  port: Number(db.port || 5432),
  persistent: true,
  onLog: () => {},
  onError: (e) => console.error('[postgres]', String(e).trim()),
});

let redis;
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  console.log('\nЗупиняю сервіси…');
  await Promise.allSettled([pg.stop(), redis?.stop()]);
  process.exit(code);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

try {
  if (!existsSync(path.join(dataDir, 'PG_VERSION'))) await pg.initialise();
  await pg.start();

  const client = pg.getPgClient();
  await client.connect();
  const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (exists.rowCount === 0) await client.query(`CREATE DATABASE "${dbName.replace(/"/g, '')}"`);
  await client.end();
  console.log(`✔ PostgreSQL  localhost:${db.port || 5432}/${dbName}`);

  redis = new RedisMemoryServer({
    instance: { port: Number(redisUrl.port || 6379), args: ['--save', '', '--appendonly', 'no'] },
  });
  await redis.start();
  console.log(`✔ Redis       localhost:${await redis.getPort()}`);
  console.log('Сервіси працюють. Ctrl+C — зупинити.');
  if (process.send) process.send('ready');
} catch (err) {
  console.error('Не вдалося запустити сервіси:', err?.message ?? err);
  await stop(1);
}
