'use client';

import { useEffect } from 'react';
import { startMetrika } from '@/lib/metrika/browser';
import { metrikaPage } from '@/lib/metrika/config';

export default function Metrika() {
  useEffect(() => {
    if (!metrikaPage(new URL(window.location.href), window.top !== window)) return;
    const request = new AbortController();
    async function connect() {
      try {
        const response = await fetch('/api/metrika', { cache: 'no-store', signal: request.signal });
        if (!response.ok) return;
        const { counter } = await response.json() as { counter?: { counterId: string; webvisor: boolean } | null };
        if (!request.signal.aborted && counter) startMetrika(window, counter.counterId, counter.webvisor === true);
      } catch {
        // Аналитика не должна мешать работе страницы при сбое сети.
      }
    }
    void connect();
    return () => request.abort();
  }, []);
  return null;
}
