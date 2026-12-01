import {state} from '@/lib/event/server';
import {activePhase} from '@/lib/event/config';
import {responseError} from '@/lib/participant/server';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { published: config, revision } = await state();
    const serverTime = Date.now();
    return Response.json({ config, mode: activePhase(config, serverTime), revision, serverTime }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return responseError(error);
  }
}
