#!/usr/bin/env node
// Старт на Railway: міграції → Caddy + api + worker + web в одному контейнері.
// Якщо будь-який процес зупиняється, зупиняємось усі — платформа перезапустить сервіс.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env, NODE_ENV: 'production' };
if (env.STORAGE_LOCAL_DIR) mkdirSync(env.STORAGE_LOCAL_DIR, { recursive: true });

const migrate = spawnSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
  cwd: path.join(root, 'packages/db'),
  env,
  stdio: 'inherit',
});
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 3000);
}
function start(name, command, args, options = {}) {
  const child = spawn(command, args, { cwd: root, env, stdio: 'inherit', ...options });
  children.push(child);
  child.on('exit', (code) => {
    console.error(`[start] ${name} зупинився (код ${code})`);
    stop(code || 1);
  });
}
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));

start('api', 'node', ['dist/main.js'], { cwd: path.join(root, 'apps/api') });
start('worker', 'node', ['dist/main.js'], { cwd: path.join(root, 'apps/worker') });
start('web', 'node', ['apps/web/server.js'], {
  cwd: path.join(root, 'apps/web/.next/standalone'),
  // Зовнішній порт (PORT) слухає Caddy; Next — лише всередині контейнера.
  env: { ...env, PORT: '3000', HOSTNAME: '127.0.0.1' },
});
start('caddy', 'caddy', ['run', '--config', 'docker/Caddyfile.railway', '--adapter', 'caddyfile']);
