import { barrels } from './barrels/index.mjs';
import { grid } from './grid/index.mjs';
import { createPoll } from './questions.mjs';

export const staticFiles = new Map(Object.entries({
  '/assets/brand.svg': 'lib/assets/brand-invitro-ru.svg',
  '/assets/favicon.svg': 'show-games/web/mark.svg',
  '/admin.css': 'show-games/web/admin.css',
  '/graphics-panel.js': 'show-games/web/graphics-panel.js',
  '/broadcast.js': 'show-games/web/broadcast.js',
  '/game-sound.js': 'show-games/web/game-sound.js',
  '/cast.css': 'show-games/web/cast.css',
  '/questions-display.js': 'show-games/web/questions-display.js',
}));
for (const cue of ['grid-open', 'grid-reset', 'poll-question', 'poll-correct', 'poll-wrong', 'studio-in', 'studio-out', 'barrel-roll', 'barrel-clear']) {
  staticFiles.set(`/sounds/${cue}.ogg`, `show-games/sounds/${cue}.ogg`);
}
export const displayFiles = new Set(staticFiles.keys());

const poll = {
  id: 'poll',
  title: '100 к 1',
  description: 'Вопросы с открытием ответов',
  create: createPoll,
  sources: ['show-games/questions.mjs'],
  control: {
    html: 'show-games/web/questions-control.html',
    css: 'show-games/web/questions-control.css',
    js: 'show-games/web/questions-control.js',
  },
  display: 'show-games/web/questions-display.html',
  assets: {},
};

export const mechanics = [grid, poll, barrels];
const reservedIds = new Set(['admin', 'assets', 'display', 'display-settings']);

for (const { id, control, display, assets, controlAssets = {} } of mechanics) {
  if (!/^[a-z][a-z0-9-]*$/.test(id) || reservedIds.has(id)) {
    throw new Error(`Недопустимый или повторяющийся идентификатор игры: ${id}`);
  }
  reservedIds.add(id);
  staticFiles.set(`/${id}/control.css`, control.css);
  staticFiles.set(`/${id}/control.js`, control.js);
  staticFiles.set(`/display/${id}`, display);
  displayFiles.add(`/display/${id}`);
  for (const [name, path] of Object.entries(assets)) {
    const url = `/${id}/${name}`;
    staticFiles.set(url, path);
    displayFiles.add(url);
  }
  for (const [name, path] of Object.entries(controlAssets)) staticFiles.set(`/${id}/${name}`, path);
}
