// An event belongs to one exact attempt, never to an address or a subject.
// A late bounce from a previous generation must not invalidate the next one.
export async function applyReceipt(pool, service, receipt) {
  if (!['delivered','hard_bounced'].includes(receipt.status)) return;
  const status=receipt.status==='delivered'?'sent':'undelivered';
  const card=/^postcard-([a-f0-9-]{36})@(\d{13})$/.exec(receipt.key);
  const ticket=/^ticket-(\d+)-(\d+)@(\d{13})$/.exec(receipt.key);
  if (service==='broadcast' && card) {
    return pool.query("UPDATE broadcast_posts SET delivery=$1 WHERE kind='postcard' AND state='saved' AND id=$2 AND attempted=$3 AND delivery IN ('sent','queued','sending') AND delivery<>$1",
      [status,card[1],card[2]]);
  }
  if (service==='participation' && ticket) {
    return pool.query("UPDATE ticket_mail SET state=$1 WHERE ticket=$2 AND generation=$3 AND attempted=$4 AND state IN ('sent','pending','sending') AND state<>$1",
      [status,ticket[1],ticket[2],ticket[3]]);
  }
}

export function followReceipts(service,pool,env) {
  const processed=new Map();
  let busy=false;
  async function update(){
    if (busy) return;
    busy=true;
    try {
      const res=await fetch(new URL('/receipts',env.MAIL_SERVICE_URL),{
        redirect:'error',signal:AbortSignal.timeout(5000),headers:{Authorization:'Bearer '+env.MAIL_SERVICE_TOKEN},
      });
      if (!res.ok) throw Error('Missing report');
      const entries=await res.json();
      const keys=new Set(entries.map(row=>row.key));
      for(const key of processed.keys()) if (!keys.has(key)) processed.delete(key);
      for(const row of entries) {
        if (processed.get(row.key)===row.status) continue;
        await applyReceipt(pool,service,row);
        processed.set(row.key,row.status);
      }
    } catch { console.warn('Delivery reconciliation unavailable'); }
    finally { busy=false; }
  }
  setInterval(update,60000).unref();
}
