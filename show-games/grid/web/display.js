import { connect, element, numbers, showMessage } from './shared.js';

const board = document.querySelector('#board');
const counter = document.querySelector('#counter');
const connection = document.querySelector('#connection');
const reveal = document.querySelector('#reveal');
const fullscreen = document.querySelector('.fullscreen');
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

connect('display', cards => {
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
  showMessage(connection, '');
}, () => {
  live = false;
  showMessage(connection, 'Восстанавливаем связь с пультом…');
});

fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    fullscreen.title = 'Нажмите F11 для полноэкранного режима';
  }
});
document.addEventListener('fullscreenchange', () => {
  fullscreen.setAttribute('aria-label', document.fullscreenElement ? 'Выйти из полноэкранного режима' : 'Включить полноэкранный режим');
});
