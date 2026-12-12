import { readMetrika } from '@/lib/metrika/server';
import { responseError } from '@/lib/participant/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const settings = await readMetrika();
    const counter = settings.enabled ? { counterId: settings.counterId, webvisor: settings.webvisor } : null;
    return Response.json({ counter }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return responseError(error);
  }
}
