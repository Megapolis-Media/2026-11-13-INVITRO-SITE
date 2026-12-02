import { siteAssets } from './assets.mjs';
import { createGame } from './game.mjs';

export const grid = {
  id: 'grid',
  title: 'Суперигра',
  description: 'Поле 3×3 с картинками и подписями',
  create: createGame,
  sources: ['show-games/grid/index.mjs', 'show-games/grid/assets.mjs', 'show-games/grid/game.mjs'],
  control: 'show-games/grid/web/moderator.html',
  display: 'show-games/grid/web/display.html',
  controlAssets: { 'moderator.js': 'show-games/grid/web/moderator.js' },
  assets: Object.fromEntries([
    ...['game.css', 'shared.js', 'display.js'].map(name => [name, 'show-games/grid/web/' + name]),
    ...Object.entries(siteAssets).map(([name, path]) => ['assets/' + name, path]),
  ]),
};
