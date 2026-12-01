import { handleSupport } from '@/lib/support/bridge';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handleSupport(request, (await context.params).path);
}

export const POST = GET;
