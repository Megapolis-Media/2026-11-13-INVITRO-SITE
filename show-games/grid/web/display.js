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

function roundedTrapezoid(width, height, inset, radius) {
  const slant = Math.hypot(inset, height);
  const dx = inset / slant;
  const dy = height / slant;
  const topFactor = (1 + dx) / dy;
  const bottomFactor = (1 - dx) / dy;
  const corner = Math.min(
    radius,
    width / (2 * topFactor),
    (width - 2 * inset) / (2 * bottomFactor),
    slant / (topFactor + bottomFactor),
  );
  const top = corner * topFactor;
  const bottom = corner * bottomFactor;
  const upperX = top * dx;
  const upperY = top * dy;
  const lowerX = inset - bottom * dx;
  const lowerY = height - bottom * dy;
  const arc = `A ${corner} ${corner} 0 0 1`;
  return `path("M ${top} 0 H ${width - top}
    ${arc} ${width - upperX} ${upperY}
    L ${width - lowerX} ${lowerY} ${arc} ${width - inset - bottom} ${height}
    H ${inset + bottom} ${arc} ${lowerX} ${lowerY}
    L ${upperX} ${upperY} ${arc} ${top} 0 Z")`.replace(/\s+/g, ' ');
}

const lastTile = tiles.at(-1).tile;
new ResizeObserver(() => {
  const tile = getComputedStyle(lastTile);
  const width = parseFloat(tile.width);
  const height = parseFloat(tile.height);
  if (width <= 4 || height <= 2) return;
  const screen = getComputedStyle(board.parentElement);
  const gap = parseFloat(getComputedStyle(board).columnGap);
  const footer = parseFloat(getComputedStyle(counter.parentElement).height);
  const inset = parseFloat(screen.paddingLeft);
  const taper = Math.max(0, (width + gap) / 3 - Number(screen.getPropertyValue('--footer-taper')) * (footer + inset));
  const radius = parseFloat(tile.borderTopLeftRadius);
  lastTile.style.setProperty('--tile-taper', `${taper}px`);
  lastTile.style.setProperty('--tile-outline', roundedTrapezoid(width, height, taper, radius));
  // The face sits inside the 1px border with another pixel of horizontal inset.
  lastTile.style.setProperty('--tile-face-outline', roundedTrapezoid(width - 4, height - 2, Math.max(0, taper - 1), radius - 1));
}).observe(lastTile, { box: 'border-box' });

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
