import { authorize } from '@/lib/event/server';
import { fail, responseError, sameOrigin } from '@/lib/participant/server';
import { metrikaSettings } from '@/lib/metrika/config';
import { readMetrika, saveMetrika } from '@/lib/metrika/server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

export async function GET(request: Request) {
  try {
    authorize(request);
    return Response.json(await readMetrika(), { headers });
  } catch (error) {
    return responseError(error);
  }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    authorize(request);
    const body = await request.json().catch(() => { throw fail('Не удалось прочитать настройки счётчика.'); });
    let settings;
    try { settings = metrikaSettings(body); }
    catch (error) { throw fail((error as Error).message); }
    return Response.json(await saveMetrika(settings), { headers });
  } catch (error) {
    return responseError(error);
  }
}
