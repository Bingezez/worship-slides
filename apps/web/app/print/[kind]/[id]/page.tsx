'use client';

/**
 * Внутрішня сторінка друку (розділ 12.2): рендерить усі слайди через SlideRenderer mode="print".
 * Worker відкриває її в Chromium і викликає page.pdf() — вигляд 1:1 з проектором.
 */
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { LiveDeckZ, resolveTheme, type LiveDeck } from '@ws/shared';
import { SlideRenderer } from '@/components/slide/SlideRenderer';
import { API_BASE } from '@/lib/config';

declare global {
  interface Window {
    __PRINT_READY?: boolean;
  }
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

function Print() {
  const token = useSearchParams().get('token');
  const [deck, setDeck] = useState<LiveDeck | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_BASE}/print/deck?token=${encodeURIComponent(token ?? '')}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => setDeck(LiveDeckZ.parse(data)))
      .catch((err: unknown) => setError(String(err)));
  }, [token]);

  // Готовність: шрифти завантажені, усі зображення декодовані, auto-fit відпрацював.
  useEffect(() => {
    if (!deck) return;
    let cancelled = false;
    (async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images].map((img) =>
          img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)),
        ),
      );
      await document.fonts.ready;
      await frame();
      await frame();
      if (!cancelled) window.__PRINT_READY = true;
    })();
    return () => {
      cancelled = true;
    };
  }, [deck]);

  if (error) return <pre>Помилка: {error}</pre>;
  if (!deck) return null;
  const pages = deck.items.flatMap((item) => item.slides.map((slide) => ({ item, slide })));

  return (
    <div style={{ background: '#000' }}>
      {pages.map(({ item, slide }, index) => (
        <div
          key={index}
          style={{
            width: 1920,
            height: 1080,
            overflow: 'hidden',
            breakInside: 'avoid',
            // після останнього слайда розрив не потрібен — інакше в PDF з'являється порожня сторінка
            breakAfter: index === pages.length - 1 ? 'auto' : 'page',
          }}
        >
          <SlideRenderer
            mode="print"
            slide={slide}
            theme={resolveTheme(deck, { themeId: null }, item)}
          />
        </div>
      ))}
    </div>
  );
}

export default function PrintPage() {
  return (
    <Suspense>
      <Print />
    </Suspense>
  );
}
