import { grid } from './grid/index.mjs';
import { createQuestionGame } from './questions.mjs';

export const staticFiles = new Map(Object.entries({
  '/assets/brand.svg': 'lib/assets/brand-invitro-ru.svg',
  '/assets/favicon.svg': 'show-games/web/mark.svg',
  '/admin.css': 'show-games/web/admin.css',
  '/display-window.js': 'show-games/web/display-window.js',
  '/graphics-panel.js': 'show-games/web/graphics-panel.js',
  '/broadcast.js': 'show-games/web/broadcast.js',
  '/cast.css': 'show-games/web/cast.css',
  '/questions-display.js': 'show-games/web/questions-display.js',
}));
export const displayFiles = new Set(staticFiles.keys());
staticFiles.set('/questions-control.js', 'show-games/web/questions-control.js');
staticFiles.set('/questions-control.css', 'show-games/web/questions-control.css');

const questionGames = [
  { id: 'poll', title: 'Опрос', description: 'Вопросы с открытием ответов' },
  { id: 'quiz', title: 'Вопрос на миллион', description: 'Четыре варианта и подсказка 50:50' },
].map(game => ({
  ...game,
  create: directory => createQuestionGame(directory, game.id, game.id === 'quiz'),
  sources: ['show-games/questions.mjs'],
  control: 'show-games/web/questions-control.html',
  display: 'show-games/web/questions-display.html',
  assets: {},
}));

export const mechanics = [grid, ...questionGames];
const reservedIds = new Set(['admin', 'assets', 'display']);

for (const { id, control, display, assets, controlAssets = {} } of mechanics) {
  if (!/^[a-z][a-z0-9-]*$/.test(id) || reservedIds.has(id)) {
    throw new Error(`Недопустимый или повторяющийся идентификатор игры: ${id}`);
  }
  reservedIds.add(id);
  staticFiles.set(`/admin/${id}`, control);
  staticFiles.set(`/display/${id}`, display);
  displayFiles.add(`/display/${id}`);
  for (const [name, path] of Object.entries(assets)) {
    const url = `/${id}/${name}`;
    staticFiles.set(url, path);
    displayFiles.add(url);
  }
  for (const [name, path] of Object.entries(controlAssets)) staticFiles.set(`/${id}/${name}`, path);
}
