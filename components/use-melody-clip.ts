import { useEffect, useMemo, useState } from 'react';

export function useMelodyClip(url: string | undefined, roundId: string | undefined) {
  const [attempt, setAttempt] = useState(0);
  const clip = useMemo(() => ({ url, roundId, attempt }), [url, roundId, attempt]);
  const [result, setResult] = useState<{ clip: typeof clip; source: string | null } | null>(null);

  useEffect(() => {
    if (!clip.url || !clip.roundId) return;
    const request = new AbortController();
    let source: string | undefined;

    async function load(url: string) {
      try {
        // These short clips are fetched whole so playback also works on hosts without HTTP ranges.
        const response = await fetch(url, { signal: request.signal });
        if (!response.ok || response.status === 206) throw new Error('Incomplete clip');
        const blob = await response.blob();
        if (!blob.size || !blob.type.startsWith('audio/')) throw new Error('Invalid clip');
        if (request.signal.aborted) return;
        source = URL.createObjectURL(blob);
        setResult({ clip, source });
      } catch {
        if (!request.signal.aborted) setResult({ clip, source: null });
      }
    }

    void load(clip.url);
    return () => {
      request.abort();
      if (source) URL.revokeObjectURL(source);
    };
  }, [clip]);

  const current = result?.clip === clip ? result : null;
  return {
    source: current?.source,
    loading: !!(url && roundId) && !current,
    failed: !!current && current.source === null,
    retry: () => setAttempt(previous => previous + 1),
  };
}
