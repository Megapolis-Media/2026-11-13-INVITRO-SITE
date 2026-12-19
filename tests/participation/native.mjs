import { readFile } from 'node:fs/promises';
import { freePort, randomToken, temporaryDatabase } from '../services/local-postgres.mjs';
import { buildService } from '../../services/shared/build.mjs';

export async function nativeParticipation(t) {
  const { sql, start, login } = await temporaryDatabase(t);
  const drawToken = randomToken();
  const token = randomToken(), mailToken = randomToken(), password = randomToken();
  sql(await readFile('deploy/microservices/participation.sql', 'utf8'));
  sql((await readFile('tests/participation/fixtures.sql', 'utf8')).replace('rehearsal-participation-only', password));
  const port = sql('SHOW port');
  const mailPort = await freePort();
  const mail = await start('tests/participation/rehearsal-mail.mjs', mailPort, {
    INVITRO_NATIVE_TEST: '1', TEST_MAIL_TOKEN: mailToken, TEST_MAIL_PORT: mailPort,
  }, '/messages');
  await buildService(new URL('../../services/participation/server.mjs', import.meta.url));
  const service = await start('services/participation/dist/server.mjs', 8093, {
    INVITRO_PUBLIC_ORIGIN: 'https://invitro.test',
    INVITRO_PARTICIPATION_TOKEN: token, INVITRO_DRAW_TOKEN: drawToken,
    INVITRO_PARTICIPATION_DB_URL: 'postgres://rehearsal_participation:' + password + '@127.0.0.1:' + port + '/postgres',
    MAIL_SERVICE_URL: mail, MAIL_SERVICE_TOKEN: mailToken, MAIL_OTP_SECRET: randomToken(),
    STUDIO_ACCESS_TOKEN: 'participation-rehearsal-studio-key',
  });
  return { sql, service, mail, token, start, login, drawToken };
}
