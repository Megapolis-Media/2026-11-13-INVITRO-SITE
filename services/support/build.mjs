import { buildService } from '../shared/build.mjs';

await buildService(new URL('./server.mjs', import.meta.url));
