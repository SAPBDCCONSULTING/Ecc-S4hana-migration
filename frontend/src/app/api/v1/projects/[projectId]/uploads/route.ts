import { passThrough } from '@/lib/api-passthrough';

// Exports can be hundreds of MB: stream them to the backend instead of using the buffering /api rewrite.
type Ctx = { params: Promise<{ projectId: string }> };

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: Ctx) {
  const { projectId } = await params;
  return passThrough(request, `/projects/${encodeURIComponent(projectId)}/uploads`);
}
