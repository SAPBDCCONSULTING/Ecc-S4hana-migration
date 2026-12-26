'use client';

import { useRef, useState } from 'react';
import { ApiRequestError } from '@/lib/api-error';

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * Appends cursor pages to a server-rendered first page. Items already shown are skipped, so a row can never
 * appear twice even if the data shifted between pages.
 */
export function useCursorPages<T extends { id: string }>(
  first: Page<T>,
  fetchPage: (cursor: string) => Promise<Page<T>>,
) {
  const [items, setItems] = useState(first.items);
  const [cursor, setCursor] = useState(first.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seen = useRef<Set<string>>(null);
  seen.current ??= new Set(first.items.map((i) => i.id));

  async function loadMore() {
    if (!cursor || loading) return;
    setLoading(true);
    setError(null);
    try {
      const page = await fetchPage(cursor);
      const known = seen.current!;
      const fresh = page.items.filter((i) => !known.has(i.id));
      fresh.forEach((i) => known.add(i.id));
      setItems((prev) => [...prev, ...fresh]);
      setCursor(page.nextCursor);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof ApiRequestError ? err.message : 'Could not load more rows. Try again.');
    } finally {
      setLoading(false);
    }
  }

  /** Changes loaded rows in place (for example after a bulk update), without reloading. */
  function updateItems(update: (item: T) => T) {
    setItems((prev) => prev.map(update));
  }

  return { items, cursor, loading, error, loadMore, updateItems };
}
