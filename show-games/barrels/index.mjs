import { RequestError } from '../http.mjs';
import { createLiveGame } from '../live-game.mjs';

const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const roundLimit = 4;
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
  if (!digits.includes(number)) throw new RequestError(422, 'Выберите цифру от 0 до 9.');
  if (state.numbers.includes(number)) throw new RequestError(409, `Бочонок № ${number} уже выкатился.`);
  if (state.numbers.length >= roundLimit) {
    throw new RequestError(409, 'Раунд завершён. Очистите дисплей для нового розыгрыша.');
  }
  return { ...state, visible: true, numbers: [...state.numbers, number] };
}

function restore(state) {
  if (typeof state?.visible !== 'boolean'
    || !Number.isSafeInteger(state.generation) || state.generation < 0
    || !Array.isArray(state.numbers) || state.numbers.length > roundLimit
    || !state.numbers.every(number => digits.includes(number))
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
  description: 'Выкатите до четырёх шаров с цифрами от 0 до 9',
  create: directory => createLiveGame(directory, {
    id: 'barrels', initial, restore, action: roll, publicState: state => ({ ...state, roundLimit }),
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
    ...Object.fromEntries(digits.map(number => [`ball-${number}.webp`, `show-games/barrels/assets/ball-${number}.webp`])),
  },
};
