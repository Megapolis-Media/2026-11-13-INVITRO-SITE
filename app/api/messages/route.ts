import { sameOrigin, responseError } from '@/lib/participant/server';
import { participantFileLimit, readUploadForm } from '@/lib/participant/media';
import { broadcastFields, forwardBroadcast } from '@/lib/broadcast/forward';
import { submitBroadcast } from '@/lib/broadcast/submit';

export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const form = await readUploadForm(req, participantFileLimit, 'Максимальный размер файла — 25 МиБ.');
    // R2 has a single writer until the media service takes over the bucket.
    const file = form.get('file');
    if (!(file instanceof File && file.size)) {
      const result = await forwardBroadcast(req, '/api/messages', broadcastFields(form));
      if (result) return result;
    }
    return await submitBroadcast(req, form);
  } catch (error) { return responseError(error); }
}
