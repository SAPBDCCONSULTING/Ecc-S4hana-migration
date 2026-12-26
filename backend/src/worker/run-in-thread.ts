import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ThreadInput, ThreadMessage } from './scan-thread.types';

/** A failure with a stable code; `retryable` failures go back to the queue, the rest fail the scan at once. */
export class ScanError extends Error {
  /**
   * @param message Shown to users, so it must not contain internals.
   * @param detail Technical detail for the logs only.
   */
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
    readonly detail?: string,
  ) {
    super(message);
  }
}

export class ScanCancelled extends Error {}

export interface ThreadOptions {
  timeoutMs: number;
  maxHeapMb: number;
  /** Polled while the thread runs; resolve true to stop the scan. Also serves as the heartbeat. */
  heartbeat: () => Promise<boolean>;
  heartbeatMs?: number;
}

/** Runs the scan thread with a hard time limit, a heap limit and cooperative cancellation. */
export function runInThread(
  input: ThreadInput,
  options: ThreadOptions,
): Promise<Extract<ThreadMessage, { ok: true }>> {
  const script = join(__dirname, 'scan-thread.js');
  if (!existsSync(script)) {
    return Promise.reject(
      new ScanError(
        'WORKER_MISCONFIGURED',
        'The scan worker is not set up correctly. Ask your administrator to check the worker logs.',
        false,
        `Scan thread not found at ${script}; build the backend first.`,
      ),
    );
  }
  return new Promise((resolve, reject) => {
    const thread = new Worker(script, {
      workerData: input,
      transferList: [input.zip],
      resourceLimits: { maxOldGenerationSizeMb: options.maxHeapMb },
    });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(poll);
      fn();
    };
    const stop = (error: Error) =>
      finish(() => {
        void thread.terminate();
        reject(error);
      });

    const timer = setTimeout(
      () =>
        stop(
          new ScanError(
            'SCAN_TIMEOUT',
            `The analysis took longer than ${Math.round(options.timeoutMs / 60_000)} minutes.`,
          ),
        ),
      options.timeoutMs,
    );
    const poll = setInterval(() => {
      options
        .heartbeat()
        .then((cancel) => {
          if (cancel) stop(new ScanCancelled('Cancelled by user'));
        })
        .catch(() => undefined); // a missed heartbeat is not fatal; the next one retries
    }, options.heartbeatMs ?? 3_000);

    thread.once('message', (message: ThreadMessage) =>
      finish(() => {
        void thread.terminate();
        if (message.ok) resolve(message);
        else reject(new ScanError(message.code, message.message, false, message.detail));
      }),
    );
    thread.once('error', (err: Error & { code?: string }) =>
      finish(() =>
        reject(
          err.code === 'ERR_WORKER_OUT_OF_MEMORY'
            ? new ScanError(
                'SCAN_OUT_OF_MEMORY',
                'The analysis ran out of memory. Export fewer packages per file, or ask your administrator to raise the scan memory limit.',
                false,
                `Heap limit ${options.maxHeapMb} MB (SCAN_MAX_HEAP_MB) reached`,
              )
            : new ScanError(
                'SCAN_CRASHED',
                'The analysis stopped unexpectedly. Try again; if it fails again, contact support with the scan number.',
                false,
                err.stack ?? err.message,
              ),
        ),
      ),
    );
    thread.once('exit', (code) =>
      finish(() =>
        reject(
          new ScanError(
            'SCAN_CRASHED',
            'The analysis stopped unexpectedly. Try again; if it fails again, contact support with the scan number.',
            false,
            `Scan thread exited with code ${code}`,
          ),
        ),
      ),
    );
  });
}
