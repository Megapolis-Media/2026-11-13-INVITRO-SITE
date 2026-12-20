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

export async function openStateFile(directory, filename, initial, restore = state => state) {
  await mkdir(directory, { recursive: true });
  const path = join(directory, filename);
  let state = initial;
  try {
    state = restore(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Не удалось прочитать сохранённые данные: ${path}`, { cause: error });
  }
  let pending = Promise.resolve();
  function update(transform, publish) {
    const result = pending.then(async () => {
      const next = transform(state);
      if (next === state) return;
      const temporary = `${path}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify(next));
      await rename(temporary, path);
      state = next;
      publish();
    });
    pending = result.catch(() => {});
    return result;
  }
  return { read: () => state, update };
}

export async function createLiveGame(directory, {
  id, initial, restore, action, publicState, moderatorState = state => state,
  canShow = () => true, asset, bodyLimit = 64 * 1024,
}) {
  const store = await openStateFile(directory, 'game.json', initial, restore);
  const feed = createFeed();
  const listeners = new Set();

  function mutate(command) {
    return store.update(state => {
      if (command?.action !== 'visibility') return action(state, command);
      if (typeof command.visible !== 'boolean') throw new RequestError(422, 'Выберите, показывать ли оверлей.');
      if (command.visible && !canShow(state)) throw new RequestError(409, 'Сначала покажите вопрос из пульта игры.');
      return state.visible === command.visible ? state : { ...state, visible: command.visible };
    }, () => {
      feed.publish();
      for (const listener of listeners) listener();
    });
  }

  return {
    async handle(request, response, url, operator, displaySettings = () => ({})) {
      const route = url.pathname.slice(id.length + 1);
      if (request.method === 'GET') {
        if (route === '/events') {
          if (operator && url.searchParams.get('view') === 'moderator') {
            feed.connect(response, () => moderatorState(store.read()));
          } else {
            feed.connect(response, () => ({ ...publicState(store.read()), ...displaySettings() }));
          }
          return;
        }
        if (asset?.(store.read(), response, route, operator)) return;
      }
      if (request.method === 'POST' && route === '/action' && operator) {
        await mutate(await readCommand(request, bodyLimit));
        response.writeHead(204).end();
        return;
      }
      throw new RequestError(404, 'Страница не найдена.');
    },
    snapshot() {
      const state = store.read();
      return { ...publicState(state), canShow: canShow(state) };
    },
    watch(listener) { listeners.add(listener); },
    publish: feed.publish,
    stop() { feed.stop(); },
  };
}
