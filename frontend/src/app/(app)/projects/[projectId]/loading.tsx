import { PageSkeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return <PageSkeleton label="Loading project" blocks={['title', 'panel', 'panel']} />;
}
