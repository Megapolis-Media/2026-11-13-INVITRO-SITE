import { mkdir, writeFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { randomToken } from '../services/local-postgres.mjs';

const root = 'work/stack-fixture/';
await mkdir(root,{recursive:true,mode:0o700});
const save = (file,text,mode=0o600) => writeFile(root+file,text,{mode,flag:'wx'});
const env = (name,vars) => save(name+'.env',Object.entries(vars).map(([k,v])=>k+'='+v+'\n').join(''));
const roles = ["INSERT INTO lottery_settings(id,open,groups,updated) VALUES(1,0,13,0);"];
function database(role) {
  const name = 'test_'+role;
  const password = randomToken();
  roles.push("CREATE ROLE "+name+" LOGIN PASSWORD '"+password+"' IN ROLE "+role+";");
  return 'postgres://'+name+':'+password+'@postgres:5432/postgres';
}
const origin = 'http://127.0.0.1:18480';
const mail = randomToken(), metrics = randomToken(), identity = randomToken(), studio = randomToken();
const draw = randomToken(), support = randomToken(), auto = randomBytes(32).toString('base64url');
const web = {
  INVITRO_PUBLIC_ORIGIN:origin,INVITRO_PUBLIC_READ_URL:'http://public-read:8091',INVITRO_METRICS_TOKEN:metrics,
  AUTODJ_READ_TOKEN_SHA256:createHash('sha256').update(auto).digest('hex'),
};
await env('postgres',{POSTGRES_DB:'postgres',POSTGRES_USER:'test_owner',POSTGRES_PASSWORD:randomToken()});
await env('public-read',{INVITRO_METRICS_TOKEN:metrics,INVITRO_PUBLIC_READ_DB_URL:database('invitro_public_reader')});
await env('identity',{INVITRO_METRICS_TOKEN:metrics,INVITRO_IDENTITY_DB_URL:database('invitro_identity_reader'),INVITRO_IDENTITY_TOKEN:identity});
await env('mock',{MOCK_KEY:support,MOCK_ORIGIN:origin});
for (const [index,name] of ['participation','broadcast','event','media','support'].entries()) {
  const prefix = 'INVITRO_'+name.toUpperCase();
  const client = name === 'support' ? prefix + '_SERVICE' : prefix;
  const token = randomToken();
  const vars = {
    INVITRO_PUBLIC_ORIGIN:origin, INVITRO_METRICS_TOKEN:metrics,[prefix+'_DB_URL']:database('invitro_'+name), [client+'_TOKEN']:token,
  };
  if (name !== 'support') vars.STUDIO_ACCESS_TOKEN = studio;
  if (['participation','broadcast'].includes(name)) Object.assign(vars,{MAIL_SERVICE_TOKEN:mail,MAIL_SERVICE_URL:'http://mail-capture:8090'});
  if (name === 'participation') Object.assign(vars,{INVITRO_DRAW_TOKEN:draw,MAIL_OTP_SECRET:randomToken()});
  if (name === 'event') Object.assign(vars,{INVITRO_DRAW_TOKEN:draw,INVITRO_DRAW_URL:web.INVITRO_PARTICIPATION_URL});
  if (['broadcast','support','media'].includes(name)) Object.assign(vars,{
    INVITRO_IDENTITY_SERVICE_TOKEN:identity, INVITRO_IDENTITY_SERVICE_URL:'http://identity:8092',
  });
  if (name === 'support') Object.assign(vars,{
    INVITRO_SUPPORT_API_KEY:support,INVITRO_SUPPORT_API_URL:'http://127.0.0.1:18100/api/v1',INVITRO_SUPPORT_LOCAL_TEST:'1',
  });
  web[client+'_TOKEN'] = token;
  web[client+'_URL'] = 'http://'+name+':'+(8093+index);
  await env(name,vars);
}
await env('web',web);
await save('test.json',JSON.stringify({origin,studio,auto,metrics}));
// Fixture files are mounted by containers running under different UIDs.
await save('roles.sql',roles.join('\n')+'\n',0o444);
await save('mail.token',mail,0o444);
await save('metrics.token',metrics,0o444);
