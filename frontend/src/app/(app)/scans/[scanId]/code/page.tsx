import {
  ObjectsSectionPage,
  objectsSectionMetadata,
  type ObjectsRouteProps,
} from '@/features/scans/ObjectsSectionPage';

export const generateMetadata = (props: ObjectsRouteProps) => objectsSectionMetadata('code', props);

export default function Page(props: ObjectsRouteProps) {
  return <ObjectsSectionPage section="code" {...props} />;
}
