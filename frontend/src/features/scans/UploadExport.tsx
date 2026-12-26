'use client';

import type { Upload, UploadLimits } from '@migrax/contracts';
import { useRouter } from 'next/navigation';
import { type DragEvent, useId, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ApiRequestError } from '@/lib/api-error';
import { uploadWithProgress } from '@/lib/api-client';
import { formatBytes } from '@/lib/format';
import styles from './UploadExport.module.css';

type Picked = { file: File; error?: string };

function checkExport(file: File, limits: UploadLimits): string | undefined {
  if (!/\.zip$/i.test(file.name)) return 'Choose a .zip file (an abapGit offline export).';
  if (file.size === 0) return 'This file is empty.';
  if (file.size > limits.maxExportBytes)
    return `This file is ${formatBytes(file.size)}; the limit is ${formatBytes(limits.maxExportBytes)}.`;
  return undefined;
}

function checkExtract(file: File, limits: UploadLimits): string | undefined {
  if (!/\.json$/i.test(file.name)) return 'Choose the extract.json file produced by the Migrax collector.';
  if (file.size > limits.maxExtractBytes)
    return `This file is ${formatBytes(file.size)}; the limit is ${formatBytes(limits.maxExtractBytes)}.`;
  return undefined;
}

/**
 * Setup step 2: upload of an abapGit export (required) and extract.json (optional). Files are checked here first
 * so a wrong file fails instantly instead of after a long upload; the server checks everything again. The upload
 * is then inspected (pre-checks) before anything is scanned.
 */
export function UploadExport({
  projectId,
  limits,
  disabledReason,
}: {
  projectId: string;
  limits: UploadLimits;
  disabledReason?: string;
}) {
  const router = useRouter();
  const exportInput = useRef<HTMLInputElement>(null);
  const extractInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const hintId = useId();
  const [exportFile, setExportFile] = useState<Picked | null>(null);
  const [extractFile, setExtractFile] = useState<Picked | null>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<{ message: string; details: string[] } | null>(null);

  const uploading = progress !== null;
  const pickExport = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setExportFile({ file, error: checkExport(file, limits) });
  };
  const pickExtract = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setExtractFile({ file, error: checkExtract(file, limits) });
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (uploading || disabledReason) return;
    for (const file of Array.from(e.dataTransfer.files)) {
      if (/\.json$/i.test(file.name)) pickExtract(file);
      else pickExport(file);
    }
  };

  const start = async () => {
    if (!exportFile || exportFile.error || extractFile?.error) return;
    const form = new FormData();
    // extract.json first: it is small and validated before the large export is streamed.
    if (extractFile) form.append('extract', extractFile.file, extractFile.file.name);
    form.append('export', exportFile.file, exportFile.file.name);
    abort.current = new AbortController();
    setError(null);
    setProgress(0);
    try {
      const upload = await uploadWithProgress<Upload>(
        `/projects/${projectId}/uploads`,
        form,
        setProgress,
        abort.current.signal,
      );
      router.push(`/projects/${projectId}/scans/new?upload=${upload.id}`);
    } catch (err) {
      setProgress(null);
      if (err instanceof ApiRequestError) {
        if (err.code === 'ABORTED') return;
        setError({ message: err.message, details: err.details.map((d) => `${d.path}: ${d.message}`) });
      } else {
        setError({ message: 'The upload failed. Try again.', details: [] });
      }
    }
  };

  const ready = exportFile && !exportFile.error && !extractFile?.error;

  return (
    <section className={styles.panel} aria-labelledby={`${hintId}-title`}>
      <h2 id={`${hintId}-title`} className={styles.title}>
        Upload the export
      </h2>
      <p className={styles.lead} id={hintId}>
        Upload the abapGit offline export (ZIP) of your custom packages. Add <code>extract.json</code> from
        the Migrax collector for system facts and usage data; without it, unused code cannot be identified.
        The export is checked first; you choose what to scan in the next steps.
      </p>

      {disabledReason ? (
        <Alert tone="info">{disabledReason}</Alert>
      ) : (
        <>
          <div
            className={`${styles.drop} ${dragging ? styles.dragging : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <p className={styles.dropText}>Drop the ZIP (and extract.json) here, or</p>
            <div className={styles.pickers}>
              <Button
                type="button"
                onClick={() => exportInput.current?.click()}
                disabled={uploading}
                aria-describedby={hintId}
              >
                Choose export ZIP
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => extractInput.current?.click()}
                disabled={uploading}
              >
                Add extract.json
              </Button>
            </div>
            <p className={styles.limit}>Up to {formatBytes(limits.maxExportBytes)}</p>
            <input
              ref={exportInput}
              type="file"
              accept=".zip,application/zip"
              className="visually-hidden"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                pickExport(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={extractInput}
              type="file"
              accept=".json,application/json"
              className="visually-hidden"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                pickExtract(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          {(exportFile || extractFile) && (
            <ul className={styles.files} aria-label="Selected files">
              {[
                exportFile && { kind: 'Export', picked: exportFile, clear: () => setExportFile(null) },
                extractFile && {
                  kind: 'extract.json',
                  picked: extractFile,
                  clear: () => setExtractFile(null),
                },
              ]
                .filter((x): x is { kind: string; picked: Picked; clear: () => void } => Boolean(x))
                .map(({ kind, picked, clear }) => (
                  <li key={kind} className={picked.error ? styles.fileBad : undefined}>
                    <span className={styles.fileKind}>{kind}</span>
                    <span className={styles.fileName}>{picked.file.name}</span>
                    <span className={styles.fileSize}>{formatBytes(picked.file.size)}</span>
                    {!uploading && (
                      <button
                        type="button"
                        className={styles.remove}
                        onClick={clear}
                        aria-label={`Remove ${picked.file.name}`}
                      >
                        Remove
                      </button>
                    )}
                    {picked.error && (
                      <span className={styles.fileError} role="alert">
                        {picked.error}
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          )}

          {error && (
            <Alert title="The export could not be uploaded">
              {error.message}
              {error.details.length > 0 && (
                <ul className={styles.details}>
                  {error.details.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              )}
            </Alert>
          )}

          {uploading && (
            <div className={styles.progress}>
              <div
                className={styles.bar}
                role="progressbar"
                aria-label="Upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round((progress ?? 0) * 100)}
              >
                <span style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
              </div>
              <span className={styles.progressText} aria-live="polite">
                {progress !== null && progress < 1
                  ? `Uploading… ${Math.round(progress * 100)}%`
                  : 'Finishing the upload…'}
              </span>
            </div>
          )}

          <div className={styles.actions}>
            {uploading ? (
              <Button type="button" onClick={() => abort.current?.abort()}>
                Cancel upload
              </Button>
            ) : (
              <Button type="button" variant="primary" disabled={!ready} onClick={start}>
                Upload and check
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
