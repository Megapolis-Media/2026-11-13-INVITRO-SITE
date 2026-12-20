import { displayFeed, setDisplayVisibility } from '/broadcast.js';
import { element, numbers } from './shared.js';
import { displaySound } from '/game-sound.js';
import { cabinetOutlines } from './cabinet-geometry.js';

const board = document.querySelector('#board');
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

const lastTile = tiles.at(-1).tile;
const screenFrame = board.parentElement;
const cabinetFrame = screenFrame.parentElement;
const face = element('div', 'tile-face');
const lens = element('span', 'tile-lens');
lens.setAttribute('aria-hidden', 'true');
face.append(...lastTile.childNodes, lens);
lastTile.append(face);
const frameResize = new ResizeObserver(() => {
  const tileStyle = getComputedStyle(lastTile);
  const width = parseFloat(tileStyle.width);
  const height = parseFloat(tileStyle.height);
  if (width <= 4 || height <= 4) return;
  const screenStyle = getComputedStyle(screenFrame);
  const cabinetStyle = getComputedStyle(cabinetFrame);
  const boardStyle = getComputedStyle(board);
  const cabinet = {
    top: 0,
    left: 0,
    width: parseFloat(cabinetStyle.width),
    height: parseFloat(cabinetStyle.height),
    radius: parseFloat(cabinetStyle.borderTopLeftRadius),
  };
  const screen = {
    left: parseFloat(cabinetStyle.paddingLeft) + parseFloat(cabinetStyle.borderLeftWidth),
    top: parseFloat(cabinetStyle.paddingTop) + parseFloat(cabinetStyle.borderTopWidth),
    width: parseFloat(screenStyle.width),
    height: parseFloat(screenStyle.height),
  };
  const tile = {
    width,
    height,
    left: screen.left + parseFloat(screenStyle.paddingLeft) + parseFloat(screenStyle.borderLeftWidth),
    top: screen.top + parseFloat(screenStyle.paddingTop) + parseFloat(screenStyle.borderTopWidth) +
      parseFloat(boardStyle.height) - height,
    border: parseFloat(tileStyle.borderTopWidth),
    radius: parseFloat(tileStyle.borderTopLeftRadius),
  };
  const paths = cabinetOutlines(cabinet, screen, tile, parseFloat(boardStyle.columnGap), parseFloat(getComputedStyle(lens).paddingTop));
  cabinetFrame.style.clipPath = `path("${paths.cabinet}")`;
  screenFrame.style.clipPath = `path("${paths.screen}")`;
  lastTile.style.clipPath = `path("${paths.tile}")`;
  lastTile.style.setProperty('--tile-caption-inset', `${paths.captionInset}px`);
  face.style.clipPath = `path("${paths.face}")`;
  lens.style.clipPath = `path("${paths.lens}")`;
  lens.style.setProperty('--tile-lens-border', `path(evenodd, "${paths.lens} ${paths.lensInside}")`);
});
frameResize.observe(lastTile, { box: 'border-box' });
frameResize.observe(cabinetFrame, { box: 'border-box' });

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
      const { zoom = 100, x = 50, y = 50 } = card.framing ?? {};
      picture.style.width = picture.style.height = `${zoom}%`;
      picture.style.left = `${(100 - zoom) * x / 100}%`;
      picture.style.top = `${(100 - zoom) * y / 100}%`;
      picture.style.objectPosition = `${x}% ${y}%`;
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
  if (wasVisible && visible && opened.length) reveal.textContent = opened.join('. ');
  wasVisible = visible;
});
