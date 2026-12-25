import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { ApiRequestError } from './api-error';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/**
 * Server Component fetch to the backend, forwarding the user's session cookie.
 * Redirects to /login on 401, shows the not-found page on 404 (including objects in other organisations),
 * and throws ApiRequestError on other failures (caught by error.tsx).
 * Memoised per request, so a layout, generateMetadata and the page can ask for the same resource once.
 */
export async function apiGet<T>(path: string): Promise<T> {
  const value = await cachedGet(path);
  if (value === NOT_FOUND) notFound();
  return value as T;
}

/** Like apiGet, but a missing resource (404) is returned as null instead of showing the not-found page. */
export async function apiGetOptional<T>(path: string): Promise<T | null> {
  const value = await cachedGet(path);
  return value === NOT_FOUND ? null : (value as T);
}

const NOT_FOUND = Symbol('not found');

const cachedGet = cache(async (path: string): Promise<unknown> => {
  const cookieHeader = (await cookies())
    .getAll()
    .map((c) => `${c.name}=${encodeURIComponent(c.value)}`)
    .join('; ');
  let response: Response;
  try {
    response = await fetch(`${API}/api/v1${path}`, {
      headers: { cookie: cookieHeader, accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ApiRequestError(
      503,
      'API_UNREACHABLE',
      'The Migrax service is not reachable. Try again shortly.',
    );
  }
  if (response.status === 401) redirect('/login');
  if (response.status === 404) return NOT_FOUND;
  if (!response.ok) throw await ApiRequestError.from(response);
  return response.json();
});
