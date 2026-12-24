import 'server-only';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/** Request headers the backend needs: session cookie, the Origin check, body framing and tracing. */
const REQUEST_HEADERS = [
  'cookie',
  'origin',
  'content-type',
  'content-length',
  'accept',
  'user-agent',
  'x-request-id',
];
const RESPONSE_HEADERS = ['content-type', 'location', 'x-request-id', 'retry-after', 'cache-control'];

/**
 * Streams a request to the backend without buffering it.
 * The `/api/*` rewrite in next.config buffers request bodies and cuts them at 10 MB (Next 16), so large uploads
 * go through a route handler that uses this instead. The client disconnecting aborts the backend request.
 */
export async function passThrough(request: Request, path: string): Promise<Response> {
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) headers.set('x-forwarded-for', forwardedFor);
  const search = new URL(request.url).search;
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';

  let upstream: Response;
  try {
    upstream = await fetch(`${API}/api/v1${path}${search}`, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      // Required by Node's fetch to send a streaming body.
      ...(hasBody ? { duplex: 'half' } : {}),
      signal: request.signal,
      cache: 'no-store',
      redirect: 'manual',
    } as RequestInit);
  } catch (err) {
    if ((err as Error).name === 'AbortError') return new Response(null, { status: 499 });
    return Response.json(
      {
        error: {
          code: 'API_UNREACHABLE',
          message: 'The Migrax service is not reachable. Try again shortly.',
        },
      },
      { status: 503 },
    );
  }
  const out = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
