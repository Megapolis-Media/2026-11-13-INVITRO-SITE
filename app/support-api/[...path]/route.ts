import { forwardSupport } from '@/lib/support/forward';
import { handleSupport } from '@/lib/support/bridge';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return await forwardSupport(request, path) ?? handleSupport(request, path);
}

export const POST = GET;
