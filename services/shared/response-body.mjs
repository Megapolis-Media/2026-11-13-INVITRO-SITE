import { Writable } from 'node:stream';

export async function writeResponseBody(body, response) {
  if (!body) {
    response.end();
    return;
  }
  // Keep the source as a Web Stream so aborts reject the awaited pipe.
  await body.pipeTo(Writable.toWeb(response));
}
