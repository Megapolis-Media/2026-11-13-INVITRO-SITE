import { displayFeed } from '/broadcast.js';
import { element, numbers } from './shared.js';

const board = document.querySelector('#board');
const counter = document.querySelector('#counter');
const reveal = document.querySelector('#reveal');
const placement = document.querySelector('#placement');
const tiles = numbers.map(id => {
  const tile = element('li', 'tile');
  board.append(tile);
  closeTile(tile, id);
  return tile;
});
let live = false;

function closeTile(tile, id) {
  tile.dataset.open = 'false';
  delete tile.dataset.text;
  delete tile.dataset.image;
  tile.replaceChildren(element('span', 'tile-number', id));
}

displayFeed('grid', ({ cards, side, visible }) => {
  placement.dataset.side = side;
  placement.hidden = !visible;
  const opened = [];
  for (const card of cards) {
    const tile = tiles[card.id - 1];
    if (!card.open) {
      if (tile.dataset.open === 'true') closeTile(tile, card.id);
      continue;
    }
    if (tile.dataset.open === 'true' && card.text === tile.dataset.text && card.image === tile.dataset.image) continue;
    const result = element('div', live ? 'tile-result tile-reveal' : 'tile-result');
    const picture = element('img', 'tile-picture');
    picture.src = card.image;
    picture.alt = '';
    result.append(picture, element('span', 'tile-index', card.id), element('span', 'tile-caption', card.text));
    tile.replaceChildren(result);
    tile.dataset.open = 'true';
    tile.dataset.text = card.text;
    tile.dataset.image = card.image;
    opened.push(`Ячейка ${card.id}. ${card.text}`);
  }
  counter.textContent = `Открыто ${cards.filter(card => card.open).length} из ${cards.length}`;
  if (live && opened.length) reveal.textContent = opened.join('. ');
  live = true;
});
