import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RequestError, readCommand, send } from '../http.mjs';
import { demoCards } from './assets.mjs';

const textLimit = 56;
const imageLimit = 700 * 1024;
const uploadLength = Math.ceil(imageLimit / 3) * 4;

function parseUpload(value) {
  const match = typeof value === 'string' && /^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[1].length > uploadLength) {
    throw new RequestError(422, 'Выберите изображение размером до 700 КБ после обработки.');
  }
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.length > imageLimit || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') {
    throw new RequestError(422, 'Не удалось прочитать изображение.');
  }
  return bytes;
}

function validText(text) {
  if (typeof text !== 'string') return false;
  const length = text.trim().length;
  return length > 0 && length <= textLimit;
}

async function loadCards(statePath) {
  try {
    const stored = JSON.parse(await readFile(statePath, 'utf8'));
    if (!Array.isArray(stored) || stored.length !== demoCards.length || !stored.every((card, index) =>
      card?.id === index + 1 && validText(card.text) && typeof card.open === 'boolean' &&
      Number.isSafeInteger(card.imageVersion) && card.imageVersion >= 0 &&
      (card.image === demoCards[index][1] || parseUpload(card.image)))) {
      throw new Error('Invalid card data');
    }
    return stored;
  } catch (error) {
    if (error.code === 'ENOENT') return demoCards.map(([text, image], index) => ({ id: index + 1, text, image, open: false, imageVersion: 0 }));
    throw new Error(`Не удалось прочитать сохранённую игру: ${statePath}`, { cause: error });
  }
}

function applyCommand(current, command) {
  if (command?.action === 'reset') return current.map(card => ({ ...card, open: false }));
  if (!Number.isInteger(command?.id) || !current[command.id - 1]) throw new RequestError(422, 'Выберите ячейку с 1 по 9.');
  const index = command.id - 1;
  const card = current[index];
  if (command.action === 'open') return card.open ? current : current.with(index, { ...card, open: true });
  if (command.action !== 'edit') throw new RequestError(422, 'Неизвестная команда.');
  if (card.open) throw new RequestError(409, 'Сначала сбросьте поле, чтобы изменить открытую карточку.');
  if (!validText(command.text)) throw new RequestError(422, `Введите текст карточки длиной до ${textLimit} символов.`);
  if (command.image !== undefined) parseUpload(command.image);
  return current.with(index, {
    ...card, text: command.text.trim(), image: command.image ?? card.image,
    imageVersion: command.image ? card.imageVersion + 1 : card.imageVersion,
  });
}

export async function createGame(dataDirectory) {
  await mkdir(dataDirectory, { recursive: true });
  const statePath = join(dataDirectory, 'game.json');
  let cards = await loadCards(statePath);
  let pending = Promise.resolve();
  const subscribers = new Map();

  function update(response, moderator) {
    const snapshot = cards.map(({ id, open, text, image, imageVersion }) => {
      if (!open && !moderator) return { id, open };
      return { id, open, text, image: image.startsWith('data:') ? `/grid/image/${id}?v=${imageVersion}` : `/grid/assets/${image}` };
    });
    response.write(`data: ${JSON.stringify(snapshot)}\n\n`);
  }

  function mutate(command) {
    const result = pending.then(async () => {
      const next = applyCommand(cards, command);
      if (next === cards) return;
      const temporary = `${statePath}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify(next));
      await rename(temporary, statePath);
      cards = next;
      for (const [response, moderator] of subscribers) update(response, moderator);
    });
    pending = result.catch(() => {});
    return result;
  }

  const heartbeat = setInterval(() => {
    for (const response of subscribers.keys()) response.write(': ping\n\n');
  }, 15_000).unref();

  return {
    async handle(request, response, url, operator) {
      if (request.method === 'GET') {
        if (url.pathname === '/grid/events') {
          const moderator = operator && url.searchParams.get('view') === 'moderator';
          response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
          subscribers.set(response, moderator);
          response.on('close', () => subscribers.delete(response));
          update(response, moderator);
          return;
        }
        const imageId = /^\/grid\/image\/([1-9])$/.exec(url.pathname);
        if (imageId) {
          const { image, open } = cards[Number(imageId[1]) - 1];
          if ((operator || open) && image.startsWith('data:')) return send(response, 200, 'image/webp', parseUpload(image));
        }
      }
      if (request.method === 'POST' && url.pathname === '/grid/action') {
        await mutate(await readCommand(request, uploadLength + 4096));
        response.writeHead(204).end();
        return;
      }
      throw new RequestError(404, 'Страница не найдена.');
    },
    stop() {
      clearInterval(heartbeat);
      for (const response of subscribers.keys()) response.end();
    },
  };
}
