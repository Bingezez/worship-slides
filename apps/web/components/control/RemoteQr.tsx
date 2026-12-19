'use client';

import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { RemoteTokenZ } from '@ws/shared';
import { Dialog, ErrorNote, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/** QR-код для пульта з телефона (розділ 9.1, F12). Токен чинний 12 годин. */
export function RemoteQr({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [link, setLink] = useState<string | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    (async () => {
      try {
        const remote = await api.post('/live/remote-token', {}, RemoteTokenZ);
        const { protocol, hostname, port } = window.location;
        // Телефон не відкриє localhost — підставляємо адресу комп'ютера в локальній мережі.
        const host = LOCAL.has(hostname) && remote.lanHosts[0] ? remote.lanHosts[0] : hostname;
        const url = `${protocol}//${host}${port ? `:${port}` : ''}/remote/${remote.roomCode}?t=${encodeURIComponent(remote.token)}`;
        const dataUrl = await QRCode.toDataURL(url, {
          margin: 1,
          width: 360,
          errorCorrectionLevel: 'M',
        });
        if (!cancelled) {
          setLink(url);
          setImage(dataUrl);
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Пульт з телефона"
      description="Відскануйте код камерою телефона. Телефон має бути в тій самій мережі Wi-Fi."
    >
      {error ? (
        <ErrorNote>{error}</ErrorNote>
      ) : !image || !link ? (
        <div className="flex justify-center p-10">
          <Spinner className="size-7" />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <img src={image} alt="QR-код пульта" className="size-64 rounded-xl bg-white p-2" />
          <p className="w-full rounded-lg bg-bg px-3 py-2 text-center font-mono text-xs break-all text-ink-mute">
            {link}
          </p>
          <p className="text-center text-xs text-ink-mute">
            Посилання діє 12 годин і не потребує входу.
          </p>
        </div>
      )}
    </Dialog>
  );
}
