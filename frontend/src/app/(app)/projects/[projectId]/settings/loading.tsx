import { PageSkeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return <PageSkeleton label="Loading settings" blocks={['title', 'panel', 'panel']} />;
}
