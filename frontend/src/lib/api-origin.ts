/**
 * Base URL of the backend API, read on the server only (also by next.config.ts, so no path aliases here).
 * API_INTERNAL_URL wins. API_INTERNAL_HOSTPORT (`host:port`, as a Render Blueprint provides it for a private
 * service, which cannot be turned into a URL there) is reached over plain HTTP on the private network.
 */
export function apiOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.API_INTERNAL_URL?.trim();
  if (url) return url.replace(/\/+$/, '');
  const hostPort = env.API_INTERNAL_HOSTPORT?.trim();
  if (hostPort) {
    if (!/^[a-z0-9.-]+:\d{1,5}$/i.test(hostPort)) {
      throw new Error(`API_INTERNAL_HOSTPORT must look like host:port, got "${hostPort}".`);
    }
    return `http://${hostPort}`;
  }
  return 'http://localhost:4000';
}
