'use client';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import styles from './ResultsPanel.module.css';

export function LoadMore({
  hasMore,
  loading,
  error,
  pageSize,
  onLoad,
}: {
  hasMore: boolean;
  loading: boolean;
  error: string | null;
  pageSize: number;
  onLoad: () => void;
}) {
  if (!hasMore && !error) return null;
  return (
    <div className={styles.footer}>
      {error && <Alert>{error}</Alert>}
      {hasMore && (
        <Button onClick={onLoad} loading={loading}>
          {error ? 'Try again' : `Show ${pageSize} more`}
        </Button>
      )}
    </div>
  );
}
