import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const compose = (args, input) => execFileSync('docker', [
  'compose','--project-name','invitro-stack-rehearsal','-f','deploy/microservices/compose.stack.yaml',...args,
],{encoding:'utf8',timeout:30000,input}).trim();

export async function startStack() {
  const config = JSON.parse(await readFile('work/stack-fixture/test.json','utf8'));
  if (config.origin !== 'http://127.0.0.1:18480') throw new Error('Expected the local test stack');
  const sql = query => compose(['exec','-T','postgres','psql','-XAtqw','-v','ON_ERROR_STOP=1','-U','test_owner','-d','postgres'],query);
  const mailbox = async () => JSON.parse(compose(['exec','-T','mail-capture','node','-e',
    "fetch('http://127.0.0.1:8090/messages').then(r=>r.text()).then(console.log)"]));
  const stop = async port => {
    const name = new Map([[8090,'mail'],[8097,'support'],[8093,'participation']]).get(port);
    if (!name) throw new Error('Unexpected service');
    compose(['stop','-t','5',name]);
  };
  const scrape = async (service,port,authorized) => {
    const source = service==='identity'?'support':service==='mail'?'participation':'web';
    const script = `const r=await fetch("http://${service}:${port}/metrics",{
      headers:${authorized} ? {Authorization:'Bearer '+process.env.INVITRO_METRICS_TOKEN} : {}
    }); console.log(JSON.stringify([r.status,await r.text()]))`;
    return JSON.parse(compose(['exec','-T',source,'node','--input-type=module','-e',script]));
  };
  return {...config,sql,mailbox,stop,scrape,bundle:compose(['exec','-T','web','cat','server.mjs'])};
}
