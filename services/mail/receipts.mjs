import { parse } from 'csv-parse/sync';
import { setTimeout as sleep } from 'node:timers/promises';

const base = 'https://goapi.unisender.ru/ru/transactional/api/v1/';
const storage = new Set(['goapi.unisender.ru','go1.unisender.ru','go2.unisender.ru','go2.s3.unisender.ru']);
const timeout = () => ({ redirect:'error', signal:AbortSignal.timeout(10000) });
async function api(config, method, params) {
  const response = await fetch(base + method + '.json', {
    ...timeout(), method:'POST', headers:{'Content-Type':'application/json','X-API-KEY':config.SMTP_PASSWORD},
    body:JSON.stringify(params),
  });
  const result = await response.json();
  if (!response.ok || result.status !== 'success') throw Error('Provider report unavailable');
  return result;
}

// A permanent refusal for this address is different from an outage, a full
// mailbox or a provider authentication error. Never alter suppression lists.
export async function suppressed(config, email) {
  try {
    const response = await fetch(base+'suppression/get.json', {
      ...timeout(), signal:AbortSignal.timeout(2500), method:'POST',
      headers:{'Content-Type':'application/json','X-API-KEY':config.SMTP_PASSWORD},
      body:JSON.stringify({email}),
    });
    const data = await response.json();
    if (response.status===400 && Number(data.code)===2902) return true;
    return response.ok && data.status==='success' && data.email?.toLowerCase()===email.toLowerCase() &&
      data.suppressions.some(s=>['permanent_unavailable','unsubscribed','spam'].includes(s.cause));
  } catch { return false; }
}

const fields = ['from_email','status','metadata'];
export function parseReceipts(csv, sender) {
  const rows = parse(csv,{bom:true,columns:true,skip_empty_lines:true,
    delimiter:csv.split('\n',1)[0].includes(';')?';':','});
  const result = [];
  for (const row of rows) {
    if (row.from_email?.toLowerCase()!==sender || !['hard_bounced','delivered'].includes(row.status)) continue;
    let key;
    try { key=JSON.parse(row.metadata)?.invitro_attempt; } catch { continue; }
    if (typeof key==='string' && /^(postcard-[a-f0-9-]{36}|ticket-\d+-\d+)@\d{13}$/.test(key))
      result.push({key,status:row.status});
  }
  return result;
}

const utc = ms => new Date(ms).toISOString().slice(0,19).replace('T',' ');
async function report(config, since, until) {
  const sender = 'no-replay@invitrotv.ru';
  const created = await api(config,'event-dump/create',{
    start_time:utc(since),end_time:utc(until),filter:{email_from:sender},limit:100000,dump_fields:fields,
  });
  const dump_id = created.dump_id ?? created.event_dump?.dump_id;
  if (!dump_id) throw Error('Missing report ID');
  try {
    for(let i=0;i<20;i++) {
      await sleep(3000);
      const {event_dump:dump}=await api(config,'event-dump/get',{dump_id});
      if (dump.dump_status==='failed') break;
      if (dump.dump_status!=='ready') continue;
      const result=[];
      for (const file of dump.files ?? []) {
        const url = new URL(file.url);
        if (url.protocol!=='https:' || !storage.has(url.hostname) || url.username || url.password || url.port ||
            Number(file.size)>24000000) throw Error('Unexpected report file');
        const res = await fetch(url,timeout()); // Never forward the API key to storage.
        if (!res.ok) throw Error('Report download failed');
        result.push(...parseReceipts(await res.text(),sender));
      }
      return result;
    }
    throw Error('Report timeout');
  } finally {
    // The provider caps simultaneous dumps. Release only this job's own temporary report.
    await api(config,'event-dump/delete',{dump_id}).catch(()=>{});
  }
}

// No accounts, addresses, message bodies or login codes in this cache.
export function receiptCache(config) {
  let updated=0, busy=false;
  const recent=new Map();
  async function refresh() {
    if (busy) return;
    busy=true;
    try {
      const now=Date.now();
      const rows=await report(config,Math.max(now-86400000, updated-900000),now);
      for(const row of rows) {
        if (recent.get(row.key)?.status!=='delivered') recent.set(row.key,{...row,at:now});
      }
      for(const [key,value] of recent) if (value.at<now-3600000) recent.delete(key);
      updated=now;
    } catch { console.warn('Mail delivery report unavailable'); }
    finally { busy=false; }
  }
  void refresh();
  setInterval(refresh,600000).unref();
  return { entries:()=>Array.from(recent.values()), updated:()=>updated };
}
