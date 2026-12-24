'use client';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div>
      <Alert title="This page could not be loaded">
        {error.message || 'Something went wrong.'}
        {error.digest && <p>Reference: {error.digest}</p>}
      </Alert>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
