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
