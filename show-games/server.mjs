import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCommand, RequestError, send } from './http.mjs';
import { createFeed, openStateFile } from './live-game.mjs';
import { displayFiles, mechanics, staticFiles } from './mechanics.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const desktop = process.argv[2] === '--desktop';
const dataDirectory = resolve(desktop ? process.argv[3] : process.argv[2] ?? resolve(project, 'work/show-games-data'));
const localHost = '127.0.0.1';
const displayHost = desktop ? process.argv[4] ?? localHost : localHost;
const port = Number(desktop ? process.argv[5] ?? 0 : process.env.SHOW_GAMES_PORT ?? 3139);
if (!isIPv4(displayHost) || displayHost === '0.0.0.0') throw new Error('Выберите IPv4-адрес этого компьютера.');
const desktopKey = desktop ? randomBytes(32).toString('hex') : undefined;
const mime = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  svg: 'image/svg+xml', webp: 'image/webp', ogg: 'audio/ogg',
};
const games = new Map();
const silentSliderValue = -81;
const defaultDisplaySettings = { backgroundGainDb: -16, backgroundMuted: false };
const validNoiseLevel = value => value === null || Number.isInteger(value) && value > silentSliderValue && value <= 0;
const displaySettings = await openStateFile(dataDirectory, 'display-settings.json', defaultDisplaySettings, saved => ({
  backgroundGainDb: validNoiseLevel(saved?.backgroundGainDb) ? saved.backgroundGainDb : defaultDisplaySettings.backgroundGainDb,
  backgroundMuted: saved?.backgroundMuted === true,
}));
const graphics = createFeed();
const adminTemplate = await readFile(new URL('web/admin.html', import.meta.url), 'utf8');
const controlMarkup = new Map(await Promise.all(mechanics.map(async ({ id, control }) =>
  [id, await readFile(resolve(project, control.html), 'utf8')])));

await Promise.all(mechanics.map(async entry => {
  try {
    games.set(entry.id, await entry.create(resolve(dataDirectory, entry.id)));
  } catch (error) {
    console.error(error);
    games.set(entry.id, null);
  }
}));
for (const game of games.values()) game?.watch?.(() => graphics.publish());

function graphicsState() {
  return {
    ...Object.fromEntries(mechanics.map(({ id }) => [id, games.get(id)?.snapshot?.() ?? null])),
    displaySettings: displaySettings.read(),
  };
}

const displaySettingsMarkup = `
    <details class="display-settings">
      <summary>Настройки дисплеев</summary>
      <div class="display-audio">
        <div class="display-audio-heading">
          <label for="display-noise">Фоновый сигнал vMix</label>
          <output id="display-noise-level" for="display-noise">−${Math.abs(defaultDisplaySettings.backgroundGainDb)} дБ</output>
        </div>
        <input id="display-noise" type="range" min="${silentSliderValue}" max="0" step="1"
          value="${defaultDisplaySettings.backgroundGainDb}" aria-describedby="display-noise-hint" disabled>
        <div class="display-audio-scale" aria-hidden="true"><span>−∞</span><span>0 дБ</span></div>
        <p id="display-noise-hint">Общий уровень для всех дисплеев. Если vMix обрезает начало звука после паузы, поднимите фон на несколько дБ.</p>
        <button id="display-noise-toggle" class="control" type="button" disabled>Выключить фон</button>
        <p id="display-noise-error" role="alert" hidden></p>
      </div>
    </details>`;

function renderDirectory(heading, showControls) {
  const cards = mechanics.map(({ id, title, description }) => `
  <li class="game"${showControls ? ` id="${id}" data-game="${id}"` : ''}>
    <header class="game-heading"><h2>${title}</h2>${showControls ? '<span class="game-status">Подключение…</span>' : ''}</header>
    <p>${description}</p>
    ${showControls ? `<div class="game-preview"><iframe src="/display/${id}?preview=1" title="Предпросмотр: ${title}" tabindex="-1"></iframe></div>` : ''}
    <div class="game-actions">
      ${showControls ? '<button class="control game-visibility" type="button" disabled>Показать</button>' : ''}
      <a class="control" href="/display/${id}" target="_blank" rel="noopener" aria-label="Дисплей: ${title}, в новой вкладке">Дисплей <span aria-hidden="true">↗</span></a>
    </div>
    ${games.get(id) ? '' : '<p class="error">Проверьте папку данных этой игры.</p>'}
    ${showControls ? controlMarkup.get(id) : ''}
  </li>`).join('');
  const controls = showControls ? mechanics.map(({ id }) =>
    `<link rel="stylesheet" href="/${id}/control.css"><script type="module" src="/${id}/control.js"></script>`).join('\n') : '';
  return adminTemplate
    .replaceAll('<!-- title -->', heading)
    .replace('<!-- controls -->', () => controls)
    .replace('<!-- display settings -->', showControls ? displaySettingsMarkup : '')
    .replace('<!-- game layout -->', showControls ? ' games-controls' : '')
    .replace('<!-- games -->', () => cards);
}

const adminPage = renderDirectory('Пульт графики', true);
const displaysPage = renderDirectory('Дисплеи игр', false);

async function handle(request, response, host, operator) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (request.headers.host !== host) throw new RequestError(403, 'Откройте приложение через локальный лаунчер.');
  const origin = `http://${host}`;
  const url = new URL(request.url, origin);
  const frameAncestors = url.pathname.startsWith('/display/') ? "'self'" : "'none'";
  response.setHeader('Content-Security-Policy', `default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors ${frameAncestors}`);

  if (request.method === 'GET') {
    if (url.pathname === '/') {
      response.writeHead(302, { Location: operator ? '/admin' : '/display' }).end();
      return;
    }
    if (operator && url.pathname === '/admin') return send(response, 200, mime.html, adminPage);
    if (operator && url.pathname.startsWith('/admin/')) {
      const id = url.pathname.slice('/admin/'.length);
      if (controlMarkup.has(id)) {
        response.writeHead(302, { Location: `/admin#${id}` }).end();
        return;
      }
    }
    if (operator && url.pathname === '/graphics/events') {
      graphics.connect(response, graphicsState);
      return;
    }
    if (url.pathname === '/display') {
      if (mechanics.length === 1 && games.get(mechanics[0].id)) {
        response.writeHead(302, { Location: `/display/${mechanics[0].id}` }).end();
        return;
      }
      return send(response, 200, mime.html, displaysPage);
    }
    const file = staticFiles.get(url.pathname);
    if (file && (operator || displayFiles.has(url.pathname))) {
      return send(response, 200, mime[file.split('.').at(-1)], await readFile(resolve(project, file)));
    }
  }

  if (!operator && request.method !== 'GET') throw new RequestError(403, 'Управление доступно в приложении.');
  const isSettingsCommand = request.method === 'POST' && url.pathname === '/display-settings/action';
  const id = url.pathname.split('/')[1];
  const game = games.get(id);
  if (!isSettingsCommand) {
    if (!games.has(id)) throw new RequestError(404, 'Страница не найдена.');
    if (!game) throw new RequestError(503, 'Проверьте папку данных этой игры.');
  }
  if (request.method === 'POST' && (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json')) {
    throw new RequestError(403, 'Откройте игровую панель, чтобы управлять игрой.');
  }
  if (isSettingsCommand) {
    const command = await readCommand(request, 1024);
    let update;
    if (command?.action === 'level' && validNoiseLevel(command.level)) update = { backgroundGainDb: command.level };
    else if (command?.action === 'mute' && typeof command.muted === 'boolean') update = { backgroundMuted: command.muted };
    else throw new RequestError(422, 'Выберите уровень фона в пределах шкалы или измените его состояние.');
    await displaySettings.update(state => {
      const next = { ...state, ...update };
      return next.backgroundGainDb === state.backgroundGainDb && next.backgroundMuted === state.backgroundMuted ? state : next;
    }, () => {
      graphics.publish();
      for (const game of games.values()) game?.publish();
    });
    response.writeHead(204).end();
    return;
  }
  await game.handle(request, response, url, operator, displaySettings.read);
}

function createEndpoint(host, displayOnly) {
  const server = createServer((request, response) => {
    const operator = !displayOnly && (!desktop || request.headers['x-show-games-desktop'] === desktopKey);
    handle(request, response, `${host}:${request.socket.localPort}`, operator).catch(error => {
      if (!error.status) console.error(error);
      if (response.headersSent || response.destroyed) return response.destroy();
      send(response, error.status ?? 500, 'application/json; charset=utf-8', JSON.stringify({
        error: error.status ? error.message : 'Не удалось выполнить команду. Проверьте доступ к папке данных.',
      }));
    });
  });
  return server;
}

function listen(server, address, requestedPort) {
  return new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, address, () => {
      server.off('error', reject);
      resolveListen(server.address().port);
    });
  });
}

const localServer = createEndpoint(localHost, false);
const displayServer = displayHost === localHost ? localServer : createEndpoint(displayHost, true);
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  graphics.stop();
  for (const game of games.values()) game?.stop();
  localServer.close();
  if (displayServer !== localServer) displayServer.close();
}

try {
  const boundPort = await listen(localServer, localHost, port);
  if (displayServer !== localServer) await listen(displayServer, displayHost, boundPort);
  const local = `http://${localHost}:${boundPort}`;
  const display = `http://${displayHost}:${boundPort}`;
  if (desktop) {
    console.log(`SHOW_GAMES_READY ${JSON.stringify({ local, display, key: desktopKey })}`);
  } else console.log(`Игровая панель: ${local}/admin`);
} catch (error) {
  stop();
  const messages = {
    EADDRINUSE: `Порт ${port} занят. Укажите другой порт.`,
    EADDRNOTAVAIL: `IP-адрес ${displayHost} недоступен. Выберите другой адрес.`,
    EACCES: `Не удалось открыть порт ${port}. Укажите другой порт.`,
  };
  console.error(`SHOW_GAMES_ERROR ${messages[error.code] ?? error.message}`);
  process.exitCode = 1;
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
if (desktop && !stopping) process.stdin.resume().once('end', stop);
