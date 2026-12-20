import { parseEnv } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

// Root-only input and output mounts. Compose raw env files preserve literal $, # and quotes.
const src = parseEnv(readFileSync('/input/invitrotv.env','utf8'));
const [db, host] = process.argv.slice(2);
if (!/^invitro_ms_[0-9a-f]{12}$/.test(db) || !/^[a-z0-9-]+$/.test(host)) throw Error('Invalid database target');
const token = () => randomBytes(32).toString('hex');
const write = (file,data,mode=0o600) => writeFileSync('/output/'+file,data,{flag:'wx',mode});
const env = (name,values) => write(name+'.env',Object.entries(values).map(([k,v])=>{
  if (!v || v.trim()!==v || /[\0\n\r]/.test(v)) throw Error('Missing or multiline '+k);
  return k+'='+v+'\n';
}).join(''));
const pick = (...names) => Object.fromEntries(names.map(k=>[k,src[k]]));
const roles = ['BEGIN;'];
function database(role) {
  const name = db+'_'+role.replace('invitro_','');
  const password = token();
  roles.push("CREATE ROLE "+name+" LOGIN PASSWORD '"+password+"' IN ROLE "+role+";",
    'GRANT CONNECT ON DATABASE '+db+' TO '+name+';', 'GRANT USAGE ON SCHEMA public TO '+name+';');
  return 'postgres://'+name+':'+password+'@'+host+':5432/'+db;
}
const metrics = token(), mail = token(), draw = token(), identity = token();
const base = { INVITRO_PUBLIC_ORIGIN:'https://invitrotv.ru',INVITRO_METRICS_TOKEN:metrics };
const web = {...base,INVITRO_TRUST_INGRESS:'1',INVITRO_PUBLIC_READ_URL:'http://public-read:8091',
  ...pick('AUTODJ_READ_TOKEN_SHA256')};
env('mail',pick('SMTP_USER','SMTP_PASSWORD','MAIL_FROM'));
env('public-read',{INVITRO_METRICS_TOKEN:metrics,INVITRO_PUBLIC_READ_DB_URL:database('invitro_public_reader')});
env('identity',{INVITRO_METRICS_TOKEN:metrics,INVITRO_IDENTITY_DB_URL:database('invitro_identity_reader'),INVITRO_IDENTITY_TOKEN:identity});
for(const [i,name] of ['participation','broadcast','event','media','support'].entries()) {
  const prefix='INVITRO_'+name.toUpperCase();
  const client=name==='support'?prefix+'_SERVICE':prefix;
  const url=database('invitro_'+name);
  const vars={...base,[prefix+'_DB_URL']:url,[client+'_TOKEN']:token()};
  if(name!=='support') Object.assign(vars,pick('STUDIO_ACCESS_TOKEN','STUDIO_PASSWORD','STUDIO_LOGIN'));
  if(['participation','broadcast'].includes(name)) Object.assign(vars,{MAIL_SERVICE_TOKEN:mail,MAIL_SERVICE_URL:'http://mail:8090'});
  if(name==='participation') Object.assign(vars,{INVITRO_DRAW_TOKEN:draw,...pick('MAIL_OTP_SECRET')});
  if(name==='event') Object.assign(vars,{INVITRO_DRAW_TOKEN:draw,INVITRO_DRAW_URL:web.INVITRO_PARTICIPATION_URL});
  if(['broadcast','media','support'].includes(name)) Object.assign(vars,{
    INVITRO_IDENTITY_SERVICE_TOKEN:identity,INVITRO_IDENTITY_SERVICE_URL:'http://identity:8092'});
  if(name==='support') Object.assign(vars,pick('INVITRO_SUPPORT_API_KEY'),
    src.INVITRO_SUPPORT_API_URL ? pick('INVITRO_SUPPORT_API_URL') : {});
  if(name==='media') write('media.url',url);
  web[client+'_TOKEN']=vars[client+'_TOKEN'];
  web[client+'_URL']='http://'+name+':'+(8093+i);
  env(name,vars);
}
env('web',web);
write('roles.sql',roles.join('\n')+'\nCOMMIT;\n');
// Bind-mounted read-only files for non-root images. The parent stays root:0700.
write('metrics.token',metrics,0o444);
write('mail.token',mail,0o444);
