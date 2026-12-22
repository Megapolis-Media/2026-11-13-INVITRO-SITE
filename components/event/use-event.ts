'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { defaultConfig, eventPollDelay, homeLayoutPhase, type EventConfig, type Phase } from '@/lib/event/config';

const RETRY_DELAY_MS = 10_000;
const REQUEST_TIMEOUT_MS = 8_000;

function readPreview() {
  return window.parent !== window && new URLSearchParams(location.search).has('preview');
}

function subscribeToLocation(onChange: () => void) {
  addEventListener('popstate', onChange);
  return () => removeEventListener('popstate', onChange);
}

export function useEvent() {
  const [config, setConfig] = useState<EventConfig>(defaultConfig);
  const [mode, setMode] = useState<Phase>('before');
  const preview = useSyncExternalStore(subscribeToLocation, readPreview, () => false);

  useEffect(() => {
    if (preview !== readPreview()) return;
    if (preview) {
      function receive(event: MessageEvent) {
        if (event.origin !== location.origin || event.source !== parent || event.data?.type !== 'invitro-preview') return;
        setConfig(event.data.config);
        setMode(event.data.mode);
      }
      addEventListener('message', receive);
      parent.postMessage({ type: 'invitro-preview-ready' }, location.origin);
      return () => removeEventListener('message', receive);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;

    function pause() {
      clearTimeout(timer);
      request?.abort();
      request = undefined;
    }

    async function refresh() {
      if (document.hidden || request) return;
      clearTimeout(timer);
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let delay = RETRY_DELAY_MS;
      try {
        const response = await fetch('/api/event', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const event: { config: EventConfig; mode: Phase; serverTime: number } = await response.json();
        if (request !== controller || controller.signal.aborted) return;
        delay = eventPollDelay(event.config, event.mode, event.serverTime);
        setConfig(event.config);
        setMode(event.mode);
      } catch {
        // Keep the last published configuration until the next successful refresh.
      } finally {
        clearTimeout(timeout);
        if (request === controller) {
          request = undefined;
          if (!document.hidden) timer = setTimeout(refresh, delay);
        }
      }
    }

    function onVisibilityChange() {
      if (document.hidden) pause();
      else void refresh();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    void refresh();
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      pause();
    };
  }, [preview]);

  const layoutMode = homeLayoutPhase(mode);
  return { config, mode, layoutMode, scene: config.scenes[layoutMode], preview };
}
