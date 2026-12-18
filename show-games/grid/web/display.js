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
  tile.style.setProperty('--reset-delay', `${(numbers.length - id) * 13}ms`);
  const cover = element('span', 'tile-number', id);
  const result = element('div', 'tile-result');
  result.setAttribute('aria-hidden', 'true');
  const art = element('div', 'tile-art');
  const picture = element('img', 'tile-picture');
  picture.alt = '';
  art.append(picture);
  const caption = element('span', 'tile-caption');
  result.append(art, element('span', 'tile-index', id), caption);
  const shutter = element('span', 'tile-shutter');
  shutter.setAttribute('aria-hidden', 'true');
  tile.append(cover, result, shutter);
  board.append(tile);
  return { tile, cover, result, picture, caption };
});
let wasVisible = false;

displayFeed('grid', state => {
  const { cards, side, visible } = state;
  playSound(state);
  placement.dataset.side = side;
  setDisplayVisibility(placement, visible);
  const opened = [];
  for (const card of cards) {
    const { tile, cover, result, picture, caption } = tiles[card.id - 1];
    const wasOpen = tile.dataset.open === 'true';
    if (card.open) {
      if (picture.getAttribute('src') !== card.image) picture.src = card.image;
      if (caption.textContent !== card.text) {
        caption.textContent = card.text;
        caption.classList.toggle('tile-caption-compact', card.text.length > 32);
      }
      if (!wasOpen) opened.push(`Ячейка ${card.id}. ${card.text}`);
    }
    if (wasOpen !== card.open) {
      tile.dataset.open = String(card.open);
      if (visible && wasVisible) tile.dataset.motion = card.open ? 'reveal' : 'reset';
      else delete tile.dataset.motion;
      cover.setAttribute('aria-hidden', String(card.open));
      result.setAttribute('aria-hidden', String(!card.open));
    }
  }
  counter.textContent = `Открыто ${cards.filter(card => card.open).length} из ${cards.length}`;
  if (wasVisible && visible && opened.length) reveal.textContent = opened.join('. ');
  wasVisible = visible;
});
