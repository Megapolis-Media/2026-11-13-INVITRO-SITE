import { grid } from './grid/index.mjs';

export const staticFiles = new Map(Object.entries({
  '/assets/brand.svg': 'lib/assets/brand-invitro-ru.svg',
  '/assets/favicon.svg': 'public/favicon.svg',
  '/admin.css': 'show-games/web/admin.css',
  '/display-window.js': 'show-games/web/display-window.js',
}));
export const displayFiles = new Set(staticFiles.keys());

export const mechanics = [grid];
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
