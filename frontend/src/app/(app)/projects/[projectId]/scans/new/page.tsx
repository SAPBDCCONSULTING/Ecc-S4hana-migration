import type { CurrentUser, Project, Scan, Upload, UploadLimits } from '@migrax/contracts';
import type { Metadata } from 'next';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { ButtonLink } from '@/components/ui/Button';
import { CheckList } from '@/components/ui/CheckList';
import { canRunScans, roleIn } from '@/features/scans/scan-access';
import { UploadExport } from '@/features/scans/UploadExport';
import { ContinueWithBlockers } from '@/features/setup/ContinueWithBlockers';
import { InspectionPending } from '@/features/setup/InspectionPending';
import { ScopePicker } from '@/features/setup/ScopePicker';
import setup from '@/features/setup/Setup.module.css';
import { SetupSteps } from '@/features/setup/SetupSteps';
import { apiGet, apiGetOptional } from '@/lib/api-server';
import { isUuid, uuidOrNotFound } from '@/lib/ids';
import { formatBytes, formatNumber } from '@/lib/format';

type Props = {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ upload?: string | string[]; step?: string | string[]; ack?: string | string[] }>;
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const projectId = uuidOrNotFound((await params).projectId);
  const project = await apiGet<Project>(`/projects/${projectId}`);
  return { title: `New scan · ${project.name}` };
}

/**
 * Setup steps 2–4 for a project: upload the export, review the pre-checks, choose the scope. The URL holds the
 * state (?upload=…&step=scope), so reloading or going back works at every step.
 */
export default async function NewScanPage({ params, searchParams }: Props) {
  const projectId = uuidOrNotFound((await params).projectId);
  const query = await searchParams;
  const uploadParam = one(query.upload);
  const uploadId = uploadParam && isUuid(uploadParam) ? uploadParam : undefined;

  const [project, user, limits, scans, upload] = await Promise.all([
    apiGet<Project>(`/projects/${projectId}`),
    apiGet<CurrentUser>('/auth/me'),
    apiGet<UploadLimits>('/system/upload-limits'),
    apiGet<{ items: Scan[] }>(`/projects/${projectId}/scans?limit=5`),
    uploadId ? apiGetOptional<Upload>(`/uploads/${uploadId}`) : Promise.resolve(null),
  ]);
  const base = `/projects/${projectId}/scans/new`;
  const canScan = canRunScans(roleIn(user, project));
  const active = scans.items.find((s) => s.status === 'queued' || s.status === 'running');
  // A foreign or unrelated upload id is treated like a missing one.
  const current = upload && upload.projectId === projectId ? upload : null;
  const missingUpload = Boolean(uploadParam) && !current;

  const header = (
    <>
      <Breadcrumbs
        items={[
          { label: 'Projects', href: '/projects' },
          { label: project.name, href: `/projects/${projectId}` },
          { label: 'New scan' },
        ]}
      />
      <PageHeader
        title={scans.items.length === 0 ? 'Set up the first scan' : 'New scan'}
        description={`ECC → S/4HANA ${project.targetRelease} · Brownfield conversion`}
      />
    </>
  );

  if (!canScan) {
    return (
      <>
        {header}
        <Alert tone="info" title="Read-only access">
          You have read-only access to this project. Ask a developer or project lead to upload an export.
        </Alert>
      </>
    );
  }

  // Step 2: upload (also after a failed or expired upload).
  if (!current || current.status === 'failed') {
    return (
      <>
        {header}
        <SetupSteps current={2} />
        <div className={setup.panel}>
          {missingUpload && (
            <Alert tone="warn" title="That upload is no longer available">
              Uploads that are not scanned are removed after a few days. Upload the export again.
            </Alert>
          )}
          {current?.status === 'failed' && (
            <Alert title={`${current.fileName} could not be read`}>
              {current.error?.message ?? 'The export could not be checked.'} Create the export again and
              upload the new file.
            </Alert>
          )}
          <UploadExport projectId={projectId} limits={limits} />
        </div>
      </>
    );
  }

  const stepHrefs = { 2: base, 3: `${base}?upload=${current.id}` };

  // Step 3 while the worker inspects the upload.
  if (current.status === 'inspecting' || !current.inspection) {
    return (
      <>
        {header}
        <SetupSteps current={3} hrefs={stepHrefs} />
        <div className={setup.panel}>
          <h2>Readiness pre-checks</h2>
          <InspectionPending upload={current} />
        </div>
      </>
    );
  }

  const inspection = current.inspection;
  const blockers = inspection.prechecks.filter((p) => p.level === 'blocker' && p.id !== 'PRE-EMPTY-001');
  const empty = inspection.objects === 0;
  const acknowledged = one(query.ack) === '1';
  const scopeHref = `${base}?upload=${current.id}&step=scope${blockers.length ? '&ack=1' : ''}`;
  const wantsScope = one(query.step) === 'scope' && !empty && (blockers.length === 0 || acknowledged);

  // Step 4: scope.
  if (wantsScope) {
    return (
      <>
        {header}
        <SetupSteps current={4} hrefs={stepHrefs} />
        <ScopePicker
          projectId={projectId}
          uploadId={current.id}
          inspection={inspection}
          savedScope={project.scope}
          acknowledged={acknowledged}
          backHref={stepHrefs[3]}
          disabledReason={
            active
              ? `Scan #${active.number} is still ${active.status === 'queued' ? 'waiting to start' : 'running'}. You can start this scan when it finishes; your upload is kept.`
              : undefined
          }
        />
      </>
    );
  }

  // Step 3: pre-check results.
  const sys = inspection.system;
  const others = inspection.prechecks.filter((p) => !blockers.includes(p));
  return (
    <>
      {header}
      <SetupSteps current={3} hrefs={stepHrefs} />
      <div className={setup.panel}>
        <h2>Readiness pre-checks</h2>
        <p className={setup.lead}>
          {current.fileName} · {formatBytes(current.sizeBytes)}
          {current.hasSeparateExtract ? ' · with separate extract.json' : ''}
        </p>
        <dl className={setup.facts}>
          <div>
            <dt>System</dt>
            <dd>{sys.sid ?? 'Unknown'}</dd>
          </div>
          <div>
            <dt>Release</dt>
            <dd>{sys.release ?? 'Unknown'}</dd>
          </div>
          <div>
            <dt>Database</dt>
            <dd>{sys.database ?? 'Unknown'}</dd>
          </div>
          <div>
            <dt>Unicode</dt>
            <dd>{sys.unicode === undefined ? 'Unknown' : sys.unicode ? 'Yes' : 'No'}</dd>
          </div>
          <div>
            <dt>Custom objects</dt>
            <dd>{formatNumber(inspection.objects)}</dd>
          </div>
          <div>
            <dt>Packages</dt>
            <dd>
              {inspection.packagesTruncated ? 'More than 5,000' : formatNumber(inspection.packages.length)}
            </dd>
          </div>
        </dl>

        {empty ? (
          <Alert title="Nothing to scan">
            This export contains no custom objects the tool can analyse (abapGit files such as
            <code> zprog.prog.abap</code>). Check that you exported the right packages, then upload again.
          </Alert>
        ) : (
          <>
            {blockers.length > 0 && <CheckList checks={blockers} />}
            {others.length > 0 ? (
              <CheckList checks={others} />
            ) : (
              blockers.length === 0 && <Alert tone="good">All pre-checks passed.</Alert>
            )}
          </>
        )}
        {inspection.warnings.length > 0 && (
          <details>
            <summary>
              {formatNumber(inspection.warnings.length)} file warning
              {inspection.warnings.length === 1 ? '' : 's'}
            </summary>
            <ul>
              {inspection.warnings.map((w, i) => (
                <li key={i}>
                  {w.file ? <code>{w.file}</code> : null} {w.message}
                </li>
              ))}
            </ul>
          </details>
        )}

        {blockers.length > 0 && !empty ? (
          <ContinueWithBlockers scopeHref={scopeHref} otherHref={base} />
        ) : (
          <div className={setup.actions}>
            <ButtonLink href={base} variant={empty ? 'primary' : 'ghost'}>
              Upload a different export
            </ButtonLink>
            {!empty && (
              <ButtonLink href={scopeHref} variant="primary">
                Choose scope
              </ButtonLink>
            )}
          </div>
        )}
      </div>
    </>
  );
}
