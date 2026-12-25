import {
  ObjectsSectionPage,
  objectsSectionMetadata,
  type ObjectsRouteProps,
} from '@/features/scans/ObjectsSectionPage';

export const generateMetadata = (props: ObjectsRouteProps) => objectsSectionMetadata('data-model', props);

export default function Page(props: ObjectsRouteProps) {
  return <ObjectsSectionPage section="data-model" {...props} />;
}
