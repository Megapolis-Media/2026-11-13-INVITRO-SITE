import { displayFeed, setDisplayVisibility } from '/broadcast.js';
import { element, numbers } from './shared.js';
import { displaySound } from '/game-sound.js';

const board = document.querySelector('#board');
const counter = document.querySelector('#counter');
const reveal = document.querySelector('#reveal');
const placement = document.querySelector('#placement');
const playSound = displaySound('grid');
const tiles = numbers.map(id => {
  const tile = element('li', 'tile');
  tile.dataset.slot = id;
  tile.dataset.open = 'false';
  const cover = element('span', 'tile-number', id);
  const result = element('div', 'tile-result');
  result.setAttribute('aria-hidden', 'true');
  const art = element('div', 'tile-art');
  const picture = element('img', 'tile-picture');
  picture.alt = '';
  art.append(picture);
  const caption = element('span', 'tile-caption');
  result.append(art, element('span', 'tile-index', id), caption);
  tile.append(cover, result);
  board.append(tile);
  return { tile, cover, result, picture, caption };
});

displayFeed('grid', state => {
  const { cards, side, visible } = state;
  playSound(state);
  placement.dataset.side = side;
  setDisplayVisibility(placement, visible);
  const opened = [];
  for (const card of cards) {
    const { tile, cover, result, picture, caption } = tiles[card.id - 1];
    if (card.open) {
      if (picture.getAttribute('src') !== card.image) picture.src = card.image;
      if (caption.textContent !== card.text) caption.textContent = card.text;
      if (tile.dataset.open === 'false') opened.push(`Ячейка ${card.id}. ${card.text}`);
    }
    tile.dataset.open = String(card.open);
    cover.setAttribute('aria-hidden', String(card.open));
    result.setAttribute('aria-hidden', String(!card.open));
  }
  counter.textContent = `Открыто ${cards.filter(card => card.open).length} из ${cards.length}`;
  if (visible && opened.length) reveal.textContent = opened.join('. ');
});
