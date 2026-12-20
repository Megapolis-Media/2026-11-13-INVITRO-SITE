import {forwardMedia} from '@/lib/participant/forward-media';
import {authorize} from '@/lib/event/server';
import {sameOrigin,responseError,fail} from '@/lib/participant/server';
import {editorFileLimit, putMedia, readUploadForm} from '@/lib/participant/media';
export const dynamic='force-dynamic';
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    authorize(req);
    const media = await forwardMedia(req, '/editor');
    if (media) return media;
    const form = await readUploadForm(req, editorFileLimit, 'Файл слишком большой. До 30 МиБ; большой ролик подключите ссылкой.');
    const file = form.get('file');
    if (!(file instanceof File) || !file.size || file.size > editorFileLimit ||
        !['image/jpeg','image/png','image/webp','video/mp4','audio/mpeg'].includes(file.type)) {
      throw fail('Можно загрузить JPG, PNG, WebP, MP4 или MP3 до 30 МиБ.');
    }
    const id = crypto.randomUUID();
    await putMedia('event/' + id, file, file.type);
    return Response.json({ url: '/api/event/media/' + id });
  } catch (error) { return responseError(error); }
}
