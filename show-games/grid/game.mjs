import { RequestError, send } from '../http.mjs';
import { createLiveGame, overlaySide } from '../live-game.mjs';
import { demoCards, siteAssets } from './assets.mjs';

const textLimit = 56;
const imageLimit = 700 * 1024;
const uploadLength = Math.ceil(imageLimit / 3) * 4;
const initialCards = demoCards.map(([text, image], index) => ({ id: index + 1, text, image, open: false, imageVersion: 0 }));

function parseUpload(value) {
  const match = typeof value === 'string' && /^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[1].length > uploadLength) throw new RequestError(422, 'Выберите изображение размером до 700 КБ после обработки.');
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.length > imageLimit || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') {
    throw new RequestError(422, 'Не удалось прочитать изображение.');
  }
  return bytes;
}

function validText(text) {
  return typeof text === 'string' && text.trim().length > 0 && text.trim().length <= textLimit;
}

function validFraming(value) {
  const { zoom, x, y } = value ?? {};
  return Number.isInteger(zoom) && zoom >= 100 && zoom <= 400 &&
    [x, y].every(position => Number.isInteger(position) && position >= 0 && position <= 100);
}

function restore(value) {
  const state = Array.isArray(value) ? { cards: value, visible: true, side: 'right' } : value;
  const cards = state?.cards;
  if (typeof state?.visible !== 'boolean' || !Array.isArray(cards) ||
    (cards.length !== initialCards.length - 1 && cards.length !== initialCards.length) || !cards.every((card, index) =>
    card?.id === index + 1 && validText(card.text) && typeof card.open === 'boolean' &&
    Number.isSafeInteger(card.imageVersion) && card.imageVersion >= 0 &&
    (card.framing === undefined || validFraming(card.framing)) &&
    (Object.hasOwn(siteAssets, card.image) || parseUpload(card.image)))) throw new Error('Invalid card data');
  return { ...state, side: overlaySide(state.side), cards: [...cards, ...initialCards.slice(cards.length)] };
}

function action(state, command) {
  const { cards } = state;
  if (command?.action === 'side') return { ...state, side: overlaySide(command.side) };
  if (command?.action === 'reset') return { ...state, cards: cards.map(card => ({ ...card, open: false })) };
  if (!Number.isInteger(command?.id) || !cards[command.id - 1]) throw new RequestError(422, `Выберите ячейку с 1 по ${cards.length}.`);
  const index = command.id - 1;
  const card = cards[index];
  if (command.action === 'open') return card.open ? state : { ...state, cards: cards.with(index, { ...card, open: true }) };
  if (command.action !== 'edit') throw new RequestError(422, 'Неизвестная команда.');
  if (card.open) throw new RequestError(409, 'Сначала сбросьте поле, чтобы изменить открытую карточку.');
  if (!validText(command.text)) throw new RequestError(422, `Введите текст карточки длиной до ${textLimit} символов.`);
  if (command.image !== undefined) parseUpload(command.image);
  let framing = command.image === undefined ? card.framing : undefined;
  if (command.framing !== undefined) {
    if (!validFraming(command.framing)) throw new RequestError(422, 'Проверьте масштаб и положение картинки.');
    const { zoom, x, y } = command.framing;
    framing = { zoom, x, y };
  }
  const updated = {
    ...card, text: command.text.trim(), image: command.image ?? card.image,
    imageVersion: command.image ? card.imageVersion + 1 : card.imageVersion,
    framing,
  };
  const targetId = command.targetId ?? card.id;
  if (!Number.isInteger(targetId) || !cards[targetId - 1]) throw new RequestError(422, 'Выберите номер ячейки из списка.');
  if (targetId === card.id) return { ...state, cards: cards.with(index, updated) };
  const target = cards[targetId - 1];
  if (target.open) throw new RequestError(409, 'Выберите закрытую ячейку.');
  const next = cards.with(index, { ...target, id: card.id, imageVersion: card.imageVersion + 1 });
  return { ...state, cards: next.with(targetId - 1, { ...updated, id: targetId, imageVersion: target.imageVersion + 1 }) };
}

function project(state, moderator) {
  return { ...state, cards: state.cards.map(({ id, open, text, image, imageVersion, framing }) => {
    if (!open && !moderator) return { id, open };
    return { id, open, text, framing, image: image.startsWith('data:') ? `/grid/image/${id}?v=${imageVersion}` : `/grid/assets/${image}` };
  }) };
}

export function createGame(dataDirectory) {
  return createLiveGame(dataDirectory, {
    id: 'grid', bodyLimit: uploadLength + 4096,
    initial: { visible: true, side: 'right', cards: initialCards },
    restore, action,
    publicState: state => project(state, false),
    moderatorState: state => project(state, true),
    asset(state, response, route, operator) {
      const match = /^\/image\/([1-9]\d*)$/.exec(route);
      const card = match && state.cards[Number(match[1]) - 1];
      if (!card) return false;
      const { image, open } = card;
      if ((!operator && !open) || !image.startsWith('data:')) return false;
      send(response, 200, 'image/webp', parseUpload(image));
      return true;
    },
  });
}
