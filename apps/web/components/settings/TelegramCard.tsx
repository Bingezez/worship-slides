'use client';

/** Підключення чату Telegram: код → боту → аудіо йде в медіатеку. */
import { useState } from 'react';
import { TelegramLinkZ, type TelegramLink } from '@ws/shared';
import { Button, ErrorNote } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export function TelegramCard() {
  const [link, setLink] = useState<TelegramLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      setLink(await api.post('/telegram/link', {}, TelegramLinkZ));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-sm text-ink-soft">
      <p>Перешліть аудіо боту — воно з’явиться в «Медіа». Файли до 20 МБ.</p>
      {link ? (
        <p>
          Напишіть своєму боту протягом 15 хвилин:{' '}
          <code className="rounded bg-bg px-2 py-1 font-mono text-ink select-all">
            /start {link.code}
          </code>
        </p>
      ) : (
        <Button onClick={connect} loading={busy}>
          Підключити чат
        </Button>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
