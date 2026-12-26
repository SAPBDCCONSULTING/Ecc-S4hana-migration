import { PageSkeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return <PageSkeleton label="Loading finding" blocks={['title', 'panel', 'table']} />;
}
