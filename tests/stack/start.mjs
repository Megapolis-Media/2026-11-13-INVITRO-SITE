import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { temporaryDatabase, freePort, randomToken } from '../services/local-postgres.mjs';
import { platform } from '../support/mock.mjs';
import { buildService } from '../../services/shared/build.mjs';
import { buildSite } from '../../services/web/site.mjs';

// Capture only the test mail addressed to .invalid, after the actual mail service accepts it.
async function captureMail(t, sink, token) {
  const mailbox = [];
  const server = createServer(async (req,res) => {
    try {
      if (req.url !== '/send' || req.headers.authorization !== 'Bearer ' + token) return res.writeHead(401).end();
      const buffers = [];
      for await (const buffer of req) buffers.push(buffer);
      const body = Buffer.concat(buffers);
      const message = JSON.parse(body);
      if (!message.to.endsWith('@example.invalid')) return res.writeHead(400).end();
      const result = await fetch(sink+'/send',{method:'POST', body,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token}});
      if (result.status === 204) mailbox.push(message);
      res.writeHead(result.status).end();
    } catch { res.writeHead(503).end(); }
  }).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  return { mail:'http://127.0.0.1:'+server.address().port, mailbox:async () => mailbox };
}

export async function startStack(t) {
  const { sql, start, login, stop } = await temporaryDatabase(t);
  const names = ['participation','broadcast','event','media','support'];
  for (const name of ['identity','public-read',...names]) {
    sql(await readFile('deploy/microservices/'+name+'.sql','utf8'));
  }
  sql('INSERT INTO lottery_settings(id,open,groups,updated) VALUES(1,0,13,0)');
  const directory = await mkdtemp(resolve('work','test-mail-'));
  t.after(() => rm(directory,{recursive:true}));
  const secret = async (name,key) => {
    const file = resolve(directory,name);
    await writeFile(file,key,{mode:0o600,flag:'wx'});
    return file;
  };
  const metrics = randomToken(), mailToken = randomToken(), identityToken = randomToken();
  const sink = await start('services/mail/server.mjs',8090,{
    INVITRO_MAIL_MODE:'sink',INVITRO_MAIL_TOKEN_FILE:await secret('mail',mailToken),
    INVITRO_METRICS_TOKEN_FILE:await secret('metrics',metrics),
  },'/healthz');
  const { mail, mailbox } = await captureMail(t,sink,mailToken);
  const read = await start('services/public-read/start.mjs',8091,{
    INVITRO_METRICS_TOKEN:metrics,INVITRO_PUBLIC_READ_DB_URL:login('invitro_public_reader'),
  });
  const identity = await start('services/identity/server.mjs',8092,{
    INVITRO_METRICS_TOKEN:metrics,INVITRO_IDENTITY_DB_URL:login('invitro_identity_reader'),INVITRO_IDENTITY_TOKEN:identityToken,
  });
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  const studio = randomToken(), draw = randomToken(), support = randomToken();
  const auto = randomBytes(32).toString('base64url');
  const mock = await platform(t,support,origin);
  const web = {
    INVITRO_PUBLIC_ORIGIN:origin, INVITRO_PUBLIC_READ_URL:read, INVITRO_WEB_PORT:port,
    INVITRO_METRICS_TOKEN:metrics, AUTODJ_READ_TOKEN_SHA256:createHash('sha256').update(auto).digest('hex'),
  };
  for (const [index,name] of names.entries()) {
    await buildService(new URL('../../services/'+name+'/server.mjs',import.meta.url));
    const prefix = 'INVITRO_'+name.toUpperCase();
    const client = name === 'support' ? prefix + '_SERVICE' : prefix;
    const token = randomToken();
    const vars = {
      INVITRO_PUBLIC_ORIGIN:origin, INVITRO_METRICS_TOKEN:metrics,[prefix+'_DB_URL']:login('invitro_'+name), [client+'_TOKEN']:token,
    };
    if (name !== 'support') vars.STUDIO_ACCESS_TOKEN = studio;
    if (['participation','broadcast'].includes(name)) Object.assign(vars,{MAIL_SERVICE_TOKEN:mailToken,MAIL_SERVICE_URL:mail});
    if (name === 'participation') Object.assign(vars,{INVITRO_DRAW_TOKEN:draw,MAIL_OTP_SECRET:randomToken()});
    if (name === 'event') Object.assign(vars,{INVITRO_DRAW_TOKEN:draw,INVITRO_DRAW_URL:web.INVITRO_PARTICIPATION_URL});
    if (['broadcast','support','media'].includes(name)) Object.assign(vars,{
      INVITRO_IDENTITY_SERVICE_TOKEN:identityToken, INVITRO_IDENTITY_SERVICE_URL:identity,
    });
    if (name === 'support') Object.assign(vars,{
      INVITRO_SUPPORT_API_KEY:support, INVITRO_SUPPORT_API_URL:mock.url, INVITRO_SUPPORT_LOCAL_TEST:'1',
    });
    web[client+'_TOKEN'] = token;
    web[client+'_URL'] = await start('services/'+name+'/dist/server.mjs',8093+index,vars);
  }
  await buildSite();
  await buildService(new URL('../../services/web/server.mjs',import.meta.url));
  await start('services/web/dist/server.mjs',port,web);
  const scrape = async (service,port,authorized) => {
    const res = await fetch('http://127.0.0.1:'+port+'/metrics',{headers:authorized?{Authorization:'Bearer '+metrics}:{}});
    return [res.status,await res.text()];
  };
  return { origin, studio, auto, sql, mailbox, metrics, stop, scrape };
}
