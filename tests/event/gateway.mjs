export { env } from './environment.mjs';
export { GET as control, POST as update } from '../../app/api/control/route.ts';
export { GET as overlay } from '../../app/api/overlay/route.ts';
export { GET as metrika, POST as counter } from '../../app/api/admin/metrika/route.ts';
export { GET as admin, POST as settings } from '../../app/api/admin/route.ts';
export { GET as registry } from '../../app/api/control/export/route.ts';
export { POST as reset } from '../../app/api/control/reset-registration/route.ts';
