import { passThrough } from '@/lib/api-passthrough';

// Uploads can be hundreds of MB: stream them to the backend instead of using the buffering /api rewrite.
// GET is handled here too, because this route takes precedence over the rewrite for this path.
type Ctx = { params: Promise<{ projectId: string }> };

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: Ctx) {
  const { projectId } = await params;
  return passThrough(request, `/projects/${encodeURIComponent(projectId)}/scans`);
}

export async function GET(request: Request, { params }: Ctx) {
  const { projectId } = await params;
  return passThrough(request, `/projects/${encodeURIComponent(projectId)}/scans`);
}
