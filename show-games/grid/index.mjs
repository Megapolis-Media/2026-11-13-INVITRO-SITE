import { siteAssets } from './assets.mjs';
import { createGame } from './game.mjs';

export const grid = {
  id: 'grid',
  title: 'Пульт управления',
  description: 'Поле 3×3 и десятая карточка',
  create: createGame,
  sources: ['show-games/grid/index.mjs', 'show-games/grid/assets.mjs', 'show-games/grid/game.mjs'],
  control: {
    html: 'show-games/grid/web/moderator.html',
    css: 'show-games/grid/web/moderator.css',
    js: 'show-games/grid/web/moderator.js',
  },
  display: 'show-games/grid/web/display.html',
  controlAssets: { 'image-editor.js': 'show-games/grid/web/image-editor.js' },
  assets: Object.fromEntries([
    ...['game.css', 'shared.js', 'display.js', 'cabinet-geometry.js'].map(name => [name, 'show-games/grid/web/' + name]),
    ...Object.entries(siteAssets).map(([name, path]) => ['assets/' + name, path]),
  ]),
};
