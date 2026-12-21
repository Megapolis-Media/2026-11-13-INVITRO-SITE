import test from 'node:test';
import assert from 'node:assert/strict';
import { recipientRejected, sendMail, smtpDiagnostic, Undeliverable } from '../../lib/mail/transport.ts';
import { applyReceipt } from '../../services/shared/receipts.mjs';
import { parseReceipts, suppressed } from '../../services/mail/receipts.mjs';

test('SMTP diagnostics keep the stage and status without exposing SMTP text or unexpected codes', () => {
  const refusal = {
    code: 'EENVELOPE',
    command: 'RCPT TO',
    responseCode: 550,
    response: '550 someone@example.invalid',
  };
  assert.deepEqual(smtpDiagnostic(refusal), { reason: 'smtp_envelope', command: 'RCPT TO', smtpStatus: 550 });
  assert.deepEqual(smtpDiagnostic({
    code: 'constructor', command: 'RCPT TO someone@example.invalid', responseCode: '550',
  }), { reason: 'smtp_unknown' });
  assert.deepEqual(smtpDiagnostic({ code: 'ETIMEDOUT', command: 'CONN' }),
    { reason: 'smtp_timeout', command: 'CONN' });
});

test('recipient refusal versus a transient or configuration failure',async t=>{
  const rcpt={command:'RCPT TO',responseCode:550,response:'550 5.1.1 user unknown'};
  assert.ok(recipientRejected(rcpt));
  for (const e of [{...rcpt,command:'MAIL FROM'},{...rcpt,responseCode:450},{...rcpt,response:'550 5.7.1 sender refused'},new Error('timeout')])
    assert.equal(recipientRejected(e),false);
  const conf={MAIL_SERVICE_URL:'http://localhost',MAIL_SERVICE_TOKEN:'a'.repeat(64)};
  let response;
  t.mock.method(globalThis,'fetch',async()=>response);
  response=new Response(null,{status:422,headers:{'X-Invitro-Delivery':'undelivered'}});
  await assert.rejects(sendMail(conf,{}),Undeliverable);
  response=new Response(null,{status:503});
  await assert.rejects(sendMail(conf,{}),e=>!(e instanceof Undeliverable));
  const email='local@example.invalid';
  for(const [cause,expected] of [['permanent_unavailable',true],['unsubscribed',true],['temporary_unavailable',false]]) {
    response=Response.json({status:'success',email,suppressions:[{cause}]});
    assert.equal(await suppressed({},email),expected);
  }
  response=Response.json({code:2902},{status:400});
  assert.equal(await suppressed({},email),true);
});

test('match exact attempt only, ignore foreign and ambiguous events',async()=>{
  const sender='studio@example.invalid';
  const event='ticket-5-2@1797763515000';
  const row=(status,from=sender)=>from+';'+status+';"{""invitro_attempt"":""'+event+'""}"';
  const events=parseReceipts(['from_email;status;metadata',row('hard_bounced'),row('soft_bounced'),
    row('hard_bounced','other@example.invalid'),sender+';hard_bounced;{}'].join('\n'),sender);
  assert.deepEqual(events,[{key:event,status:'hard_bounced'}]);
  const queries=[];
  const pool={query:(sql,values)=>queries.push({sql,values})};
  await applyReceipt(pool,'broadcast',events[0]);
  await applyReceipt(pool,'participation',{key:event,status:'soft_bounced'});
  assert.equal(queries.length,0);
  await applyReceipt(pool,'participation',events[0]);
  assert.match(queries[0].sql,/generation=\$3 AND attempted=\$4/);
  assert.deepEqual(queries[0].values,['undelivered','5','2','1797763515000']);
  await applyReceipt(pool,'broadcast',{key:'postcard-00000000-0000-0000-0000-000000000001@1797763515000',status:'delivered'});
  assert.equal(queries[1].values[0],'sent');
});
