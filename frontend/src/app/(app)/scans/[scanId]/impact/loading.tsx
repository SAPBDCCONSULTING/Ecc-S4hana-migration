import { PageSkeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return <PageSkeleton label="Loading impact map" blocks={['title', 'panel', 'table']} />;
}
