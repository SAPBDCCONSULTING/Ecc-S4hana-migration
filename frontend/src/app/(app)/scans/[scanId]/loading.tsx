import { PageSkeleton } from '@/components/ui/Skeleton';

export default function Loading() {
  return <PageSkeleton label="Loading scan" blocks={['title', 'tiles', 'table']} />;
}
