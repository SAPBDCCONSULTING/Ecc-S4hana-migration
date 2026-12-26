import { ApiRequestError } from './api-error';

/** Browser-side JSON request to the backend through the same-origin /api proxy. */
export async function apiSend<T>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers:
        body === undefined
          ? { accept: 'application/json' }
          : { 'content-type': 'application/json', accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiRequestError(
      0,
      'NETWORK',
      'Could not reach the server. Check your connection and try again.',
    );
  }
  if (!response.ok) throw await ApiRequestError.from(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Browser-side GET through the same-origin /api proxy. */
export async function apiGetClient<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiRequestError(
      0,
      'NETWORK',
      'Could not reach the server. Check your connection and try again.',
    );
  }
  if (response.status === 401) {
    window.location.assign('/login');
    throw new ApiRequestError(401, 'UNAUTHENTICATED', 'Please sign in.');
  }
  if (!response.ok) throw await ApiRequestError.from(response);
  return (await response.json()) as T;
}

/**
 * Multipart upload with progress events. fetch() cannot report upload progress, so this uses XMLHttpRequest.
 * Resolves with the parsed JSON body; rejects with ApiRequestError (status 0 for network failures or abort).
 */
export function uploadWithProgress<T>(
  path: string,
  form: FormData,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/v1${path}`);
    xhr.setRequestHeader('accept', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: unknown;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body as T);
      const error = (
        body as {
          error?: { code: string; message: string; details?: { path: string; message: string }[] };
        } | null
      )?.error;
      reject(
        new ApiRequestError(
          xhr.status,
          error?.code ?? 'UNKNOWN',
          error?.message ?? 'The server returned an unexpected response.',
          error?.details ?? [],
        ),
      );
    };
    xhr.onerror = () =>
      reject(
        new ApiRequestError(0, 'NETWORK', 'The upload was interrupted. Check your connection and try again.'),
      );
    xhr.onabort = () => reject(new ApiRequestError(0, 'ABORTED', 'Upload cancelled.'));
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(form);
  });
}
