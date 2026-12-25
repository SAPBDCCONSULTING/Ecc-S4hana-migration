'use client';

import { useEffect, useRef, useState } from 'react';

const MAX_BACKOFF_MS = 15_000;

/**
 * Polls `load` every `intervalMs` until `isDone(value)`, then calls `onDone(value)` once.
 * Backs off exponentially on errors, pauses while the tab is hidden and polls at once when it is visible again.
 * `key` restarts polling (for example a different scan id). Returns the latest value and whether the last
 * request failed.
 */
export function usePoll<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  options: { intervalMs: number; isDone: (value: T) => boolean; onDone: (value: T) => void },
): { value: T | undefined; failing: boolean } {
  const [value, setValue] = useState<T>();
  const [failing, setFailing] = useState(false);
  // Latest callbacks without restarting the loop on every render.
  const latest = useRef({ load, ...options });
  useEffect(() => {
    latest.current = { load, ...options };
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let stopped = false;
    let failures = 0;

    const schedule = (ms: number) => {
      clearTimeout(timer);
      if (!stopped && !document.hidden) timer = setTimeout(poll, ms);
    };

    async function poll() {
      controller = new AbortController();
      const { load: fetchValue, intervalMs, isDone, onDone } = latest.current;
      try {
        const next = await fetchValue(controller.signal);
        failures = 0;
        setFailing(false);
        setValue(next);
        if (isDone(next)) {
          stopped = true;
          onDone(next);
          return;
        }
        schedule(intervalMs);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        failures += 1;
        setFailing(true);
        schedule(Math.min(intervalMs * 2 ** failures, MAX_BACKOFF_MS));
      }
    }

    const onVisibility = () => {
      if (document.hidden) clearTimeout(timer);
      else schedule(0);
    };
    document.addEventListener('visibilitychange', onVisibility);
    schedule(latest.current.intervalMs);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [key]);

  return { value, failing };
}
