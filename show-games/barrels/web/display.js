import { displayFeed, element } from '/broadcast.js';
import { createDisplayAudio } from '/game-sound.js';
import { createBarrelTrail } from './trail.js';

const stage = document.querySelector('.barrel-stage');
const line = document.querySelector('.barrel-line');
const audio = createDisplayAudio(['barrel-roll', 'barrel-clear']);
const trail = createBarrelTrail(document.querySelector('.barrel-trail'));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const pending = [];
const startOffsets = {
  left: (bounds, bleed) => [-bounds.right - bleed, 0],
  right: (bounds, bleed) => [innerWidth - bounds.left + bleed, 0],
  top: (bounds, bleed) => [0, -bounds.bottom - bleed],
  bottom: (bounds, bleed) => [0, innerHeight - bounds.top + bleed],
};
let running;
let previous;
let latest;
let clearing = false;

function stopRoll() {
  running?.cancel();
  running = undefined;
  trail.clear();
  audio.stop();
}

function reset() {
  pending.length = 0;
  stopRoll();
  line.replaceChildren();
}

async function clearDisplay() {
  clearing = true;
  const moving = running?.effect.target;
  if (moving) {
    const bounds = moving.getBoundingClientRect();
    if (bounds.right <= 0 || bounds.left >= innerWidth || bounds.bottom <= 0 || bounds.top >= innerHeight) {
      moving.parentElement.dataset.waiting = '';
    } else {
      moving.style.transform = getComputedStyle(moving).transform;
    }
  }
  pending.length = 0;
  stopRoll();

  for (const piece of line.querySelectorAll('.barrel-slot:not([data-waiting]) .barrel-piece')) {
    const base = piece.style.transform ? `${piece.style.transform} ` : '';
    const frames = reducedMotion.matches ? [{ opacity: 1 }, { opacity: 0 }] : [
      { transform: `${base}rotate(0deg) scale(1)`, opacity: 1 },
      { transform: `${base}rotate(90deg) scale(.52)`, opacity: .94, offset: .55 },
      { transform: `${base}rotate(170deg) scale(.01)`, opacity: 0 },
    ];
    const animation = piece.animate(frames, {
      duration: 210, easing: 'cubic-bezier(.34, .05, .72, .94)', fill: 'forwards',
    });
    void audio.play('barrel-clear');
    await animation.finished;
  }

  line.replaceChildren();
  stage.hidden = true;
  clearing = false;
  if (latest) render(latest);
}

function add(number, animate) {
  const slot = element('li', 'barrel-slot');
  const piece = element('img', 'barrel-piece');
  piece.src = `/barrels/ball-${number}.webp`;
  piece.alt = `Бочонок № ${number}`;
  if (animate) {
    slot.dataset.waiting = '';
    pending.push({ slot, piece });
  }
  slot.append(piece);
  line.append(slot);
}

function rollNext() {
  if (!running && pending.length) {
    void audio.play('barrel-roll');
    if (reducedMotion.matches) {
      for (const { slot } of pending.splice(0)) delete slot.dataset.waiting;
    } else {
      const { slot, piece } = pending.shift();
      const bounds = slot.getBoundingClientRect();
      const [x, y] = startOffsets[stage.dataset.direction](bounds, bounds.width * .15);
      const turns = Math.max(1, Math.round(Math.hypot(x, y) / (Math.PI * bounds.width))) * Math.sign(x || y);
      const animation = piece.animate([
        { transform: `translate(${x}px, ${y}px) rotate(${turns * 360}deg)` },
        { transform: 'translate(0, 0) rotate(0deg)' },
      ], { duration: 950, easing: 'cubic-bezier(.26, .08, .27, 1)' });
      running = animation;
      delete slot.dataset.waiting;
      trail.follow(piece, bounds.width, { x: Math.sign(x), y: Math.sign(y) });
      animation.onfinish = () => {
        if (running !== animation) return;
        trail.land(piece, bounds.width);
        running = undefined;
        rollNext();
      };
    }
  }
}

reducedMotion.addEventListener('change', () => {
  if (!reducedMotion.matches) return;
  trail.clear();
  if (!running) return;
  running.cancel();
  running = undefined;
  rollNext();
});

function render(state) {
  const before = previous;
  previous = state;
  if (before?.visible && before.generation !== state.generation && !state.visible && !state.numbers.length) {
    void clearDisplay();
    return;
  }
  if (stage.dataset.position !== state.position || stage.dataset.direction !== state.direction) {
    stopRoll();
    stage.dataset.position = state.position;
    stage.dataset.direction = state.direction;
  }
  stage.hidden = !state.visible;
  if (!state.visible) {
    reset();
    return;
  }

  const continues = before?.generation === state.generation
    && before.numbers.length <= state.numbers.length
    && before.numbers.every((number, index) => state.numbers[index] === number);
  if (!continues || !before.visible) {
    reset();
    const settled = !before ? state.numbers.length : continues ? before.numbers.length : 0;
    state.numbers.forEach((number, index) => add(number, index >= settled));
  } else {
    for (const number of state.numbers.slice(before.numbers.length)) add(number, true);
  }
  rollNext();
}

displayFeed('barrels', state => {
  audio.updateBackground(state);
  latest = state;
  if (!clearing) render(state);
}, () => {
  latest = undefined;
  previous = undefined;
});
