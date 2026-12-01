import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readCommand, RequestError } from './http.mjs';

export function createFeed() {
  const clients = new Map();
  const heartbeat = setInterval(() => {
    for (const response of clients.keys()) response.write(': ping\n\n');
  }, 15_000).unref();
  const send = (response, snapshot) => response.write(`data: ${JSON.stringify(snapshot())}\n\n`);
  return {
    connect(response, snapshot) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      clients.set(response, snapshot);
      response.once('close', () => clients.delete(response));
      send(response, snapshot);
    },
    publish() {
      for (const [response, snapshot] of clients) send(response, snapshot);
    },
    stop() {
      clearInterval(heartbeat);
      for (const response of clients.keys()) response.end();
    },
  };
}

export function overlaySide(side) {
  if (side !== 'left' && side !== 'right') throw new RequestError(422, 'Выберите левую или правую треть.');
  return side;
}

export async function createLiveGame(directory, {
  id, initial, restore = state => state, action, publicState, moderatorState = state => state,
  canShow = () => true, asset, bodyLimit = 64 * 1024,
}) {
  await mkdir(directory, { recursive: true });
  const path = join(directory, 'game.json');
  let state;
  try {
    state = restore(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Не удалось прочитать сохранённую игру: ${path}`, { cause: error });
    state = initial;
  }
  const feed = createFeed();
  const listeners = new Set();
  let pending = Promise.resolve();

  function mutate(command) {
    const result = pending.then(async () => {
      let next;
      if (command?.action === 'visibility') {
        if (typeof command.visible !== 'boolean') throw new RequestError(422, 'Выберите, показывать ли оверлей.');
        if (command.visible && !canShow(state)) throw new RequestError(409, 'Сначала покажите вопрос из пульта игры.');
        next = state.visible === command.visible ? state : { ...state, visible: command.visible };
      } else next = action(state, command);
      if (next === state) return;
      const temporary = `${path}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify(next));
      await rename(temporary, path);
      state = next;
      feed.publish();
      for (const listener of listeners) listener();
    });
    pending = result.catch(() => {});
    return result;
  }

  return {
    async handle(request, response, url, operator) {
      const route = url.pathname.slice(id.length + 1);
      if (request.method === 'GET') {
        if (route === '/events') {
          const project = operator && url.searchParams.get('view') === 'moderator' ? moderatorState : publicState;
          feed.connect(response, () => project(state));
          return;
        }
        if (asset?.(state, response, route, operator)) return;
      }
      if (request.method === 'POST' && route === '/action' && operator) {
        await mutate(await readCommand(request, bodyLimit));
        response.writeHead(204).end();
        return;
      }
      throw new RequestError(404, 'Страница не найдена.');
    },
    snapshot() {
      return { ...publicState(state), canShow: canShow(state) };
    },
    watch(listener) { listeners.add(listener); },
    stop() { feed.stop(); },
  };
}
