import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {siteFonts} from './site-fonts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'work', 'mail-preview');
const from = 'Новогодний телецентр ИНВИТРО <no-replay@invitrotv.ru>';
const participant = {first: 'Мария', name: 'Мария Иванова', email: 'maria@company.test'};

const vite = await createServer({
  root, configFile: false, publicDir: false,
  plugins: [siteFonts(root, false)],
  optimizeDeps: {noDiscovery: true, include: []},
  server: {middlewareMode: true, watch: null, ws: false},
});

try {
  const [{codeMail, ticketMail, postcardMail, escapeHtml}, {standaloneTicket}, {postcards}] = await Promise.all([
    vite.ssrLoadModule('/lib/mail/templates.ts'),
    vite.ssrLoadModule('/lib/ticket-standalone.ts'),
    vite.ssrLoadModule('/lib/broadcast/catalog.ts'),
  ]);
  await mkdir(output, {recursive: true});
  const examples = [{id: 'code', title: 'Код входа', ...codeMail(participant.email, '684295')}];

  for (const ticket of [
    {id: 'first-ticket', title: 'Первый билет', file: 'INVITRO-ticket-112.svg', number: '1-111', earned: false},
    {id: 'second-ticket', title: 'Второй билет', file: 'INVITRO-ticket-113.svg', number: '1-112', earned: true},
  ]) {
    await writeFile(join(output, ticket.file), standaloneTicket(ticket.number, participant.name, ticket.earned, '', false));
    examples.push({...ticket, ...ticketMail(participant.email, participant.first, ticket.number)});
  }
  for (const {id, html} of examples) await writeFile(join(output, id + '.html'), html);

  for (const art of postcards) {
    const illustration = await readFile(join(root, 'public', art.image.slice(1)));
    const message = postcardMail({
      to: 'alexey@company.test', recipient: 'Алексей', sender: participant.name, position: 'Юг',
      body: 'Спасибо за твою поддержку в этом году! Желаю тёплых праздников и хороших новостей в новом году.',
    }, art, 'data:image/webp;base64,' + illustration.toString('base64'));
    await writeFile(join(output, art.id + '.html'), message.html.replace('<html lang="ru">', '<html lang="ru"><head><meta charset="utf-8"></head>'));
    examples.push({id: art.id, title: art.title, ...message});
  }

  const nav = examples.map(({id, title}) => `<a href="#${id}">${escapeHtml(title)}</a>`).join('');
  const sections = examples.map(({id, title, subject, to, file}) => `
    <article id="${id}">
      <header><h2>${escapeHtml(title)}</h2>
        <dl><dt>Тема</dt><dd>${escapeHtml(subject)}</dd><dt>От</dt><dd>${escapeHtml(from)}</dd><dt>Кому</dt><dd>${escapeHtml(to)}</dd></dl>
      </header>
      <iframe title="${escapeHtml(title)}" src="./${id}.html" sandbox></iframe>
      ${file ? `<div class="attachment"><a href="./${file}">${file}</a><img src="./${file}" alt="${escapeHtml(title)}"></div>` : ''}
    </article>`).join('');

  await writeFile(join(output, 'index.html'), `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Письма ИНВИТРО</title>
<style>
:root{color:#172b34;background:#f2f5f6;font-family:system-ui,-apple-system,sans-serif}
body{margin:0 auto;width:min(1240px,calc(100% - 32px));padding:36px 0 56px}
h1{font-size:clamp(28px,5vw,44px);margin:0 0 10px}p{line-height:1.55}
nav{display:flex;flex-wrap:wrap;gap:8px 18px;margin:20px 0 28px}
a{color:#005a70;text-underline-offset:.2em}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;align-items:start}
article{background:white;border:1px solid #d5e0e4;border-radius:12px;min-width:0;overflow:hidden}
article header{padding:18px 22px 12px;border-bottom:1px solid #e6edef}
h2{font-size:1.2rem;margin:0 0 8px}dl{font-size:.875rem;display:grid;grid-template-columns:auto 1fr;gap:5px 12px;margin:0;overflow-wrap:anywhere}
dt{color:#49616d}dd{margin:0}
.attachment{padding:0 22px 18px}.attachment img{display:block;width:100%;margin-top:8px}
iframe{width:100%;height:760px;border:0;display:block}
@media (max-width:760px){main{grid-template-columns:1fr}iframe{height:660px}}
#code iframe,#first-ticket iframe,#second-ticket iframe{height:440px}
</style></head>
<body><h1>Письма Новогоднего телецентра ИНВИТРО</h1>
<p>Предпросмотр шаблонов на вымышленных данных. Служебный подвал добавляется UniSender при отправке.</p>
<nav aria-label="Письма">${nav}</nav><main>${sections}</main></body></html>`);

  console.log(join(output, 'index.html'));
} finally {
  await vite.close();
}
