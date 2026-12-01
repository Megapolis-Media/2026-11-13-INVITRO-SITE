import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RequestError, send } from './http.mjs';
import { mechanics, staticFiles } from './mechanics.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const desktop = process.argv[2] === '--desktop';
const dataDirectory = resolve(desktop ? process.argv[3] : process.argv[2] ?? resolve(project, 'work/show-games-data'));
const port = Number(desktop ? 0 : process.env.SHOW_GAMES_PORT ?? 3139);
const mime = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  svg: 'image/svg+xml', webp: 'image/webp',
};
const games = new Map();
const adminTemplate = await readFile(new URL('web/admin.html', import.meta.url), 'utf8');

await Promise.all(mechanics.map(async entry => {
  try {
    games.set(entry.id, await entry.create(resolve(dataDirectory, entry.id)));
  } catch (error) {
    console.error(error);
    games.set(entry.id, null);
  }
}));

function renderDirectory(heading, showControls) {
  const cards = mechanics.map(({ id, title, description }) => `
  <li class="game">
    <h2>${title}</h2>
    <p>${description}</p>
    <div class="game-actions">
      ${showControls ? `<a class="control primary" href="/admin/${id}">Пульт</a>` : ''}
      <a class="control" data-game-display href="/display/${id}" target="invitro-${id}-display">Дисплей <span aria-hidden="true">↗</span></a>
    </div>
    ${games.get(id) ? '' : '<p class="error">Проверьте папку данных этой игры.</p>'}
  </li>`).join('');
  return adminTemplate.replaceAll('<!-- title -->', heading).replace('<!-- games -->', () => cards);
}

const adminPage = renderDirectory('Игры эфира', true);
const displaysPage = renderDirectory('Дисплеи игр', false);

async function handle(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  const host = `127.0.0.1:${server.address().port}`;
  if (request.headers.host !== host) throw new RequestError(403, 'Откройте приложение через локальный лаунчер.');
  const origin = `http://${host}`;
  const url = new URL(request.url, origin);

  if (request.method === 'GET') {
    if (url.pathname === '/') {
      response.writeHead(302, { Location: '/admin' }).end();
      return;
    }
    if (url.pathname === '/admin') return send(response, 200, mime.html, adminPage);
    if (url.pathname === '/display') {
      if (mechanics.length === 1 && games.get(mechanics[0].id)) {
        response.writeHead(302, { Location: `/display/${mechanics[0].id}` }).end();
        return;
      }
      return send(response, 200, mime.html, displaysPage);
    }
    const file = staticFiles.get(url.pathname);
    if (file) return send(response, 200, mime[file.split('.').at(-1)], await readFile(resolve(project, file)));
  }

  const id = url.pathname.split('/')[1];
  if (!games.has(id)) throw new RequestError(404, 'Страница не найдена.');
  const game = games.get(id);
  if (!game) throw new RequestError(503, 'Проверьте папку данных этой игры.');
  if (request.method === 'POST' && (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json')) {
    throw new RequestError(403, 'Откройте игровую панель, чтобы управлять игрой.');
  }
  await game.handle(request, response, url);
}

const server = createServer((request, response) => {
  handle(request, response).catch(error => {
    if (!error.status) console.error(error);
    if (response.headersSent || response.destroyed) return response.destroy();
    send(response, error.status ?? 500, 'application/json; charset=utf-8', JSON.stringify({
      error: error.status ? error.message : 'Не удалось выполнить команду. Проверьте доступ к папке данных.',
    }));
  });
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const game of games.values()) game?.stop();
  server.close();
}

server.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}`;
  if (desktop) console.log(`SHOW_GAMES_READY ${url}`);
  else console.log(`Игровая панель: ${url}/admin`);
});

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
if (desktop) process.stdin.resume().once('end', stop);
