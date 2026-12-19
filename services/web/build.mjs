import { buildService } from '../shared/build.mjs';
import { buildSite } from './site.mjs';

await buildSite();
await buildService(new URL('./server.mjs', import.meta.url));
