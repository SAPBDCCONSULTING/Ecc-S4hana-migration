'use client';

import type { AiKind, AiResult, FindingAi } from '@migrax/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { usePoll } from '@/hooks/usePoll';
import { apiGetClient, apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import { AnswerMeta, ExplanationView, FixView } from './AiAnswer';
import styles from './AiAssist.module.css';

const PENDING = new Set(['queued', 'running']);
const isPending = (r: AiResult | null) => Boolean(r && PENDING.has(r.status));

const KIND: Record<AiKind, { title: string; action: string; intro: string }> = {
  explain: {
    title: 'Explanation',
    action: 'Explain this finding',
    intro: 'What the code does at these places, what breaks in S/4HANA and how to approach it.',
  },
  fix: {
    title: 'Suggested fix',
    action: 'Suggest a fix',
    intro: 'A proposed code change, checked automatically against the code and the rule.',
  },
};

/** Polls the finding's AI state while a request is queued or running; mounted only then. */
function Poller({ findingId, onUpdate }: { findingId: string; onUpdate: (next: FindingAi) => void }) {
  const { failing } = usePoll<FindingAi>(
    `ai:${findingId}`,
    async (signal) => {
      const next = await apiGetClient<FindingAi>(`/findings/${findingId}/ai`, signal);
      onUpdate(next);
      return next;
    },
    { intervalMs: 2_000, isDone: (v) => !isPending(v.explain) && !isPending(v.fix), onDone: onUpdate },
  );
  return failing ? <p className={styles.meta}>Connection problem; still trying…</p> : null;
}

function Part({
  kind,
  result,
  canGenerate,
  busy,
  error,
  onAsk,
}: {
  kind: AiKind;
  result: AiResult | null;
  canGenerate: boolean;
  busy: boolean;
  error: string | null;
  onAsk: (kind: AiKind) => void;
}) {
  const k = KIND[kind];
  const pending = isPending(result);
  const failed = result?.status === 'failed';
  const done = result?.status === 'succeeded';
  return (
    <section className={styles.part} aria-labelledby={`ai-${kind}`} aria-busy={pending || undefined}>
      <div className={styles.partHead}>
        <h3 id={`ai-${kind}`}>{k.title}</h3>
        {/* An answer for this code is kept and reused, so there is nothing to ask again once it exists. */}
        {canGenerate && !pending && !done && (
          <Button type="button" loading={busy} onClick={() => onAsk(kind)}>
            {failed ? 'Try again' : k.action}
          </Button>
        )}
      </div>
      <div aria-live="polite">
        {error && <Alert>{error}</Alert>}
        {pending && (
          <p className={styles.working}>
            <span className={styles.spinner} aria-hidden="true" />
            Working on it. This usually takes 10 to 60 seconds; you can leave the page and come back.
          </p>
        )}
        {failed && result.error && (
          <Alert tone="warn" title="The AI request failed">
            {result.error.message}
          </Alert>
        )}
        {done && result.explanation && <ExplanationView explanation={result.explanation} />}
        {done && result.fix && <FixView fix={result.fix} validation={result.validation} />}
        {done && <AnswerMeta result={result} />}
        {!result && !error && <p className={styles.intro}>{k.intro}</p>}
      </div>
    </section>
  );
}

/**
 * AI explanation and fix suggestion for a finding. Hidden when AI is not set up; read-only for viewers
 * (they see answers others asked for). Answers are labelled as suggestions and never applied.
 */
export function AiAssist({
  findingId,
  initial,
  settingsHref,
  canManage,
}: {
  findingId: string;
  initial: FindingAi;
  settingsHref: string;
  /** Leads and admins, who can switch AI on. */
  canManage: boolean;
}) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState<AiKind | null>(null);
  const [errors, setErrors] = useState<Partial<Record<AiKind, string>>>({});
  if (!state.available) return null;

  const pending = isPending(state.explain) || isPending(state.fix);
  const hasAnswers = Boolean(state.explain || state.fix);

  async function ask(kind: AiKind) {
    setBusy(kind);
    setErrors((e) => ({ ...e, [kind]: undefined }));
    try {
      const result = await apiSend<AiResult>('POST', `/findings/${findingId}/ai`, { kind });
      setState((s) => ({ ...s, [kind]: result }));
    } catch (err) {
      const message =
        err instanceof ApiRequestError ? err.message : 'Could not start the request. Try again.';
      setErrors((e) => ({ ...e, [kind]: message }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="ai-title">
      <div className={styles.head}>
        <h2 id="ai-title">AI assist</h2>
        <Badge tone="info">AI suggestion, review before use</Badge>
      </div>
      {!state.enabled ? (
        <p className={styles.intro}>
          AI assist is off for this project.{' '}
          {canManage ? (
            <>
              You can turn it on in <Link href={settingsHref}>project settings</Link>.
            </>
          ) : (
            'A project lead or admin can turn it on in project settings.'
          )}
        </p>
      ) : state.unavailableReason && !hasAnswers ? (
        <p className={styles.intro}>{state.unavailableReason}</p>
      ) : (
        <>
          {!state.canGenerate && !hasAnswers && (
            <p className={styles.intro}>No AI answers yet. Developers, leads and admins can ask for one.</p>
          )}
          {(['explain', 'fix'] as const).map((kind) =>
            state.canGenerate || state[kind] ? (
              <Part
                key={kind}
                kind={kind}
                result={state[kind]}
                canGenerate={state.canGenerate}
                busy={busy === kind}
                error={errors[kind] ?? null}
                onAsk={ask}
              />
            ) : null,
          )}
          {state.canGenerate && (
            <p className={styles.meta}>
              Asking sends this object&rsquo;s source code to the AI provider. Answers for unchanged code are
              reused.
            </p>
          )}
        </>
      )}
      {pending && <Poller findingId={findingId} onUpdate={setState} />}
    </section>
  );
}
