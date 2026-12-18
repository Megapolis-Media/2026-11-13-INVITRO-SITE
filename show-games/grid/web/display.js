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

function roundedTrapezoid(width, height, taper, radius, { inset = 0, shoulder = 0 } = {}) {
  const slope = taper / (height - shoulder);
  // An equal inset from the sloping edges moves the upper corners farther in.
  const sideFactor = slope + Math.hypot(1, slope);
  const padding = Math.min(inset, height / 4, width / (4 * sideFactor));
  const left = padding * sideFactor;
  const right = width - left;
  const base = height - padding;
  const faceHeight = base - shoulder - padding;
  const faceTaper = slope * faceHeight;
  const slant = Math.hypot(faceTaper, faceHeight);
  const dx = faceTaper / slant;
  const dy = faceHeight / slant;
  const topFactor = (1 + dx) / dy;
  const bottomFactor = (1 - dx) / dy;
  const corner = Math.min(
    radius,
    (right - left) / (2 * topFactor),
    (right - left - 2 * faceTaper) / (2 * bottomFactor),
    slant / (topFactor + bottomFactor),
  );
  const top = corner * topFactor;
  const bottom = corner * bottomFactor;
  const upperX = top * dx;
  const upperY = shoulder + padding + top * dy;
  const lowerX = faceTaper - bottom * dx;
  const lowerY = base - bottom * dy;
  const arc = `A ${corner} ${corner} 0 0 1`;
  const start = shoulder
    ? `M 0 0 H ${width} V ${shoulder}`
    : `M ${left + top} ${padding} H ${right - top} ${arc} ${right - upperX} ${upperY}`;
  const end = shoulder
    ? `L 0 ${shoulder} Z`
    : `L ${left + upperX} ${upperY} ${arc} ${left + top} ${padding} Z`;
  return `${start}
    L ${right - lowerX} ${lowerY} ${arc} ${right - faceTaper - bottom} ${base}
    H ${left + faceTaper + bottom} ${arc} ${left + lowerX} ${lowerY}
    ${end}`.replace(/\s+/g, ' ');
}

function setFrameOutline(frame, style, shoulder, taper) {
  const path = roundedTrapezoid(
    parseFloat(style.width),
    parseFloat(style.height),
    taper,
    parseFloat(style.borderBottomLeftRadius),
    { shoulder },
  );
  frame.style.setProperty('--frame-outline', `path("${path}")`);
}

const lastTile = tiles.at(-1).tile;
const screenFrame = board.parentElement;
const cabinetFrame = screenFrame.parentElement;
const lens = element('span', 'tile-lens');
lens.setAttribute('aria-hidden', 'true');
lastTile.append(lens);
const frameResize = new ResizeObserver(() => {
  const tile = getComputedStyle(lastTile);
  const width = parseFloat(tile.width);
  const height = parseFloat(tile.height);
  if (width <= 4 || height <= 2) return;
  const screen = getComputedStyle(screenFrame);
  const cabinet = getComputedStyle(cabinetFrame);
  const gap = parseFloat(getComputedStyle(board).columnGap);
  const footer = parseFloat(getComputedStyle(counter.parentElement).height);
  const inset = parseFloat(screen.paddingLeft);
  const boardInset = inset + parseFloat(screen.borderTopWidth);
  const rim = parseFloat(cabinet.paddingTop);
  const fourthRow = 3 * (height + gap);
  const frameTaper = (width + gap) / 3;
  const footerTaper = Number(screen.getPropertyValue('--footer-taper'));
  const taper = Math.max(0, frameTaper - footerTaper * (footer + inset));
  const radius = parseFloat(tile.borderTopLeftRadius);
  const outline = roundedTrapezoid(width, height, taper, radius);
  // Both layers sit inside the 1px border with another pixel of horizontal inset.
  const faceWidth = width - 4;
  const faceHeight = height - 2;
  const faceTaper = Math.max(0, taper - 1);
  const face = roundedTrapezoid(faceWidth, faceHeight, faceTaper, radius - 1);
  const lensInset = parseFloat(getComputedStyle(lens).paddingTop);
  const lensOutline = roundedTrapezoid(faceWidth, faceHeight, faceTaper, radius, { inset: lensInset });
  const lensInner = roundedTrapezoid(faceWidth, faceHeight, faceTaper, radius - 1, { inset: lensInset + 1 });
  lastTile.style.setProperty('--tile-taper', `${taper}px`);
  lastTile.style.setProperty('--tile-outline', `path("${outline}")`);
  lastTile.style.setProperty('--tile-face-outline', `path("${face}")`);
  lens.style.setProperty('--tile-lens-outline', `path("${lensOutline}")`);
  lens.style.setProperty('--tile-lens-border', `path(evenodd, "${lensOutline} ${lensInner}")`);
  setFrameOutline(cabinetFrame, cabinet, fourthRow + boardInset + rim + parseFloat(cabinet.borderTopWidth), frameTaper);
  setFrameOutline(screenFrame, screen, fourthRow + boardInset - .55 * rim, frameTaper - footerTaper * footer);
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
