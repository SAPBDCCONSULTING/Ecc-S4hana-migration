import type { Project, Scan, ScanObjectDetail } from '@migrax/contracts';
import type { Metadata } from 'next';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { ObjectDetail } from '@/features/objects/ObjectDetail';
import { OBJECT_SECTIONS, sectionOfType } from '@/features/scans/object-sections';
import { apiGet } from '@/lib/api-server';
import { uuidOrNotFound } from '@/lib/ids';
import { OBJECT_TYPE_LABEL } from '@/lib/format';
import styles from './page.module.css';

type Props = { params: Promise<{ objectId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const objectId = uuidOrNotFound((await params).objectId);
  const object = await apiGet<ScanObjectDetail>(`/scan-objects/${objectId}`);
  return { title: object.name };
}

export default async function ObjectPage({ params }: Props) {
  const objectId = uuidOrNotFound((await params).objectId);
  const object = await apiGet<ScanObjectDetail>(`/scan-objects/${objectId}`);
  const section = sectionOfType(object.type);
  const scan = await apiGet<Scan>(`/scans/${object.scanId}`);
  const project = await apiGet<Project>(`/projects/${scan.projectId}`);

  return (
    <>
      <Breadcrumbs
        items={[
          { label: 'Projects', href: '/projects' },
          { label: project.name, href: `/projects/${project.id}` },
          { label: `Scan #${scan.number}`, href: `/scans/${scan.id}` },
          { label: OBJECT_SECTIONS[section].title, href: `/scans/${scan.id}/${section}` },
          { label: object.name },
        ]}
      />
      <header className={styles.header}>
        <h1>{object.name}</h1>
        <p className={styles.sub}>
          {OBJECT_TYPE_LABEL[object.type] ?? object.type}
          {object.package && (
            <>
              {' · Package '}
              <code>{object.package}</code>
            </>
          )}
          {object.tableClass && ` · ${object.tableClass}`}
        </p>
        {object.description && <p className={styles.description}>{object.description}</p>}
      </header>
      <ObjectDetail object={object} />
    </>
  );
}
