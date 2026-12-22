import { RequestError } from '../http.mjs';
import { createLiveGame } from '../live-game.mjs';

const numbers = [1, 2, 3, 4];
const positions = ['top', 'center', 'bottom'];
const directions = ['left', 'right', 'top', 'bottom'];
const defaultLayout = { position: 'bottom', direction: 'right' };
const initial = { visible: false, numbers: [], generation: 0, ...defaultLayout };

function roll(state, command) {
  if (command?.action === 'layout') {
    const { position = state.position, direction = state.direction } = command;
    if (!positions.includes(position) || !directions.includes(direction)) {
      throw new RequestError(422, 'Выберите положение ряда и сторону выката.');
    }
    return position === state.position && direction === state.direction ? state : { ...state, position, direction };
  }
  if (command?.action === 'clear') {
    return state.numbers.length ? { ...state, visible: false, numbers: [], generation: state.generation + 1 } : state;
  }
  if (command?.action !== 'roll') throw new RequestError(422, 'Неизвестная команда.');
  const { number } = command;
  if (!numbers.includes(number)) throw new RequestError(422, 'Выберите бочонок от 1 до 4.');
  if (state.numbers.includes(number)) throw new RequestError(409, `Бочонок № ${number} уже выкатился.`);
  return { ...state, visible: true, numbers: [...state.numbers, number] };
}

function restore(state) {
  if (typeof state?.visible !== 'boolean'
    || !Number.isSafeInteger(state.generation) || state.generation < 0
    || !Array.isArray(state.numbers) || !state.numbers.every(number => numbers.includes(number))
    || new Set(state.numbers).size !== state.numbers.length || (state.visible && !state.numbers.length)) {
    throw new Error('Не удалось восстановить выпавшие бочонки.');
  }
  return {
    visible: state.visible, numbers: state.numbers, generation: state.generation,
    position: positions.includes(state.position) ? state.position : defaultLayout.position,
    direction: directions.includes(state.direction) ? state.direction : defaultLayout.direction,
  };
}

export const barrels = {
  id: 'barrels',
  title: 'Бочонки',
  description: 'Выкатите четыре шара в порядке розыгрыша',
  create: directory => createLiveGame(directory, {
    id: 'barrels', initial, restore, action: roll, publicState: state => state,
    canShow: state => state.numbers.length > 0,
  }),
  sources: ['show-games/barrels/index.mjs'],
  control: {
    html: 'show-games/barrels/web/control.html',
    css: 'show-games/barrels/web/control.css',
    js: 'show-games/barrels/web/control.js',
  },
  display: 'show-games/barrels/web/display.html',
  assets: {
    'display.js': 'show-games/barrels/web/display.js',
    'display.css': 'show-games/barrels/web/display.css',
    'trail.js': 'show-games/barrels/web/trail.js',
    ...Object.fromEntries(numbers.map(number => [`ball-${number}.webp`, `show-games/barrels/assets/ball-${number}.webp`])),
  },
};
