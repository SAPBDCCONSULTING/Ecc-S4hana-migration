import type { FindingFacets, Impact, Project, Scan } from '@migrax/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { ImpactMap, MAX_DRAWN_NODES } from '@/features/impact/ImpactMap';
import { RulePicker } from '@/features/impact/RulePicker';
import type { SearchParams } from '@/features/scans/findings-query';
import { ScanHeader } from '@/features/scans/ScanHeader';
import { apiGet } from '@/lib/api-server';
import { formatNumber, OBJECT_TYPE_LABEL } from '@/lib/format';
import { uuidOrNotFound } from '@/lib/ids';
import styles from './page.module.css';

type Props = { params: Promise<{ scanId: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  return { title: `Impact · Scan #${scan.number}` };
}

export default async function ImpactPage({ params, searchParams }: Props) {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  if (scan.status !== 'succeeded') redirect(`/scans/${scan.id}`);
  const [project, facets] = await Promise.all([
    apiGet<Project>(`/projects/${scan.projectId}`),
    apiGet<FindingFacets>(`/scans/${scan.id}/findings/facets`),
  ]);
  const rules = facets.rule;
  const asked = (await searchParams).ruleId;
  const wanted = (Array.isArray(asked) ? asked[0] : asked)?.toUpperCase();
  // An unknown or outdated rule in the URL falls back to the most frequent one instead of failing.
  const ruleId = rules.find((r) => r.value === wanted)?.value ?? rules[0]?.value;

  if (!ruleId) {
    return (
      <>
        <ScanHeader project={project} scan={scan} current="Impact" />
        <EmptyState title="Nothing to map">No SAP change affects the objects in this scan.</EmptyState>
      </>
    );
  }

  const impact = await apiGet<Impact>(`/scans/${scan.id}/impact?ruleId=${encodeURIComponent(ruleId)}`);
  const affected = impact.nodes.filter((n) => n.affected).length;
  const dependent = impact.nodes.length - affected;
  const drawable = impact.nodes.length <= MAX_DRAWN_NODES;

  return (
    <>
      <ScanHeader project={project} scan={scan} current="Impact" />
      <div className={styles.stack}>
        <div className={styles.head}>
          <RulePicker rules={rules} value={ruleId} />
          <p className={styles.summary}>
            <strong>{formatNumber(impact.affectedTotal)}</strong>{' '}
            {impact.affectedTotal === 1 ? 'object needs' : 'objects need'} work for this change;{' '}
            <strong>{formatNumber(dependent)}</strong> more depend on them and need testing.
          </p>
        </div>
        {impact.truncated && (
          <p className={styles.note} role="note">
            This change reaches more objects than the map shows (up to 300 objects, 6 steps away). The
            findings list has every affected object.
          </p>
        )}
        {drawable ? (
          <ImpactMap impact={impact} />
        ) : (
          <p className={styles.note} role="note">
            {formatNumber(impact.nodes.length)} objects are too many to draw clearly, so they are listed
            below.
          </p>
        )}
        <details className={styles.list} open={!drawable}>
          <summary>Objects in this map ({formatNumber(impact.nodes.length)})</summary>
          <div className={styles.scroll} tabIndex={0} role="region" aria-label="Objects in the impact map">
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Object</th>
                  <th scope="col">Type</th>
                  <th scope="col">Impact</th>
                  <th scope="col" className={styles.num}>
                    Steps from the change
                  </th>
                </tr>
              </thead>
              <tbody>
                {impact.nodes.map((n) => (
                  <tr key={n.id}>
                    <td>
                      <Link
                        href={n.findingId ? `/findings/${n.findingId}` : `/objects/${n.id}`}
                        className={styles.mono}
                      >
                        {n.name}
                      </Link>
                    </td>
                    <td>{OBJECT_TYPE_LABEL[n.type] ?? n.type}</td>
                    <td>{n.affected ? 'Needs work' : 'Depends on it (test)'}</td>
                    <td className={styles.num}>{n.depth}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </>
  );
}
