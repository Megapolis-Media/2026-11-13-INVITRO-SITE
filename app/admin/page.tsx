'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Inbox as InboxIcon,Radio,CalendarDays,Users,MonitorPlay,Trophy,BookOpen,Save,Eye,Upload,Download,Search,Play,Square,Settings,ArrowLeft,Check,ExternalLink} from 'lucide-react';
import {defaultConfig,EventConfig,Phase,phases,phaseNames,blockNames,Block,homeLayoutPhase,activePhase} from '@/lib/event/config';
import {exportTickets,TicketRow,download,ticketJPEG} from '@/lib/event/exports';
import {roundWorkbook} from '@/lib/event/round-export';
import {studioAuthorization} from '@/lib/event/studio-authorization';
import {drawnTicketIds,exactTicketId,prizeMatches,parseRound,type RoundTicket} from '@/lib/event/drawn-ticket';
import Inbox from '../studio/inbox';
import MetrikaSettingsPanel from './metrika';
import './admin.css';
const tabs=[['scenes','Сайт и режимы',MonitorPlay],['schedule','Расписание',CalendarDays],['tickets','Билеты',Users],['inbox','Заявки',InboxIcon],['winners','Победители',Trophy],['air','Графика vMix',Radio],['settings','Регистрация',Settings],['metrika','Яндекс.Метрика',MonitorPlay]] as const;
type TicketMatch={id:number;number:string;name:string;agglomeration:string;kind:string};
const demoTickets=[
 ['12-746','Анна','Иванова','Москва'],['2-746','Игорь','Соколов','Юг'],
 ['3-246','Елена','Петрова','Урал'],['8-136','Олег','Орлов','Москва'],
 ['1-111','Мария','Волкова','Юг'],['4-867','Сергей','Белов','Урал'],
 ['3-167','Ольга','Смирнова','Москва'],['2-127','Илья','Морозов','Юг'],
].map(([number,first,last,agglomeration])=>({
 number,first,last,agglomeration,name:`${first} ${last}`,email:`demo-${number}@example.invalid`,
}));
export default function Admin(){const [key,setKey]=useState(''),[signed,setSigned]=useState(false),[demo,setDemo]=useState(false),[config,setConfig]=useState<EventConfig>(structuredClone(defaultConfig)),[revision,setRevision]=useState(0),[tab,setTab]=useState('scenes'),[phase,setPhase]=useState<Phase>('before'),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reg,setReg]=useState<any>(null),[rows,setRows]=useState<TicketRow[]>([]),[query,setQuery]=useState(''),[loadedQuery,setLoadedQuery]=useState<string|null>(null),[next,setNext]=useState<number|null>(null),[ticket,setTicket]=useState(''),[manualTicket,setManualTicket]=useState<TicketMatch|null>(null),[matches,setMatches]=useState<TicketMatch[]|null>(null),[airTicket,setAirTicket]=useState(''),[airMatch,setAirMatch]=useState<TicketMatch|null>(null),[overlay,setOverlay]=useState(''),[preview,setPreview]=useState(false),[device,setDevice]=useState('desktop'),[prize,setPrize]=useState(''),[avatar,setAvatar]=useState(''),[place,setPlace]=useState(1),[confirmPublish,setConfirmPublish]=useState(false),[dirty,setDirty]=useState(false);const frame=useRef<HTMLIFrameElement>(null),cancel=useRef<AbortController|null>(null);
const [published,setPublished]=useState<EventConfig|null>(null);
const [round,setRound]=useState('');
const [roundResults,setRoundResults]=useState<RoundTicket[]|null>(null);
const [unordered,setUnordered]=useState(false);
const groups=useMemo(()=>roundResults && prizeMatches(round,roundResults),[round,roundResults]);
const found=unordered?manualTicket:groups?.main;
function clearDraw(){
 setRoundResults(null);
 setManualTicket(null);
 setMatches(null);
}
const parsedRound=parseRound(round);
const digits=round.trim().slice(-3);
async function searchRound(){
 setRoundResults(null);
 await run(async()=>{
  if(!parsedRound)throw Error('Введите номер, например 12-746.');
  const results=demo
   ? demoTickets.filter(row=>row.number.endsWith(digits.slice(-1)))
   : (await request('/api/control?round='+encodeURIComponent(round))).matches;
  setRoundResults(results);
 });
}
async function exportRound(){
 if(!groups||!roundResults?.length||!parsedRound)return;
 const {number}=parsedRound;
 await run(async()=>{
  const contacts=demo
   ? demoTickets.filter(row=>row.number.endsWith(digits.slice(-1)))
   : (await request('/api/control/export?round='+encodeURIComponent(number))).rows;
  const file=await roundWorkbook(number,groups,contacts);
  download(file,`${demo?'demo-':''}invitro-winners-${number}.xlsx`);
  setStatus(`Excel по номеру ${number} готов. Билетов в выгрузке: ${roundResults.length}.`);
 });
}
useEffect(()=>{const params=new URLSearchParams(location.search);if(params.get('demo')==='1'){setDemo(true);setSigned(true);if(params.get('tab')==='inbox')setTab('inbox')}},[]);
useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(dirty)e.preventDefault()};addEventListener('beforeunload',warn);return()=>removeEventListener('beforeunload',warn)},[dirty]);
function sendPreview(){frame.current?.contentWindow?.postMessage({type:'invitro-preview',config,mode:phase},location.origin)}
useEffect(()=>{sendPreview();const ready=(e:MessageEvent)=>{if(e.origin===location.origin&&e.source===frame.current?.contentWindow&&e.data?.type==='invitro-preview-ready')sendPreview()};addEventListener('message',ready);return()=>removeEventListener('message',ready)},[config,phase,preview]);
async function request(path:string,body?:any){const r=await fetch(path,{method:body?'POST':'GET',headers:{Authorization:studioAuthorization(key),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});const d:any=await r.json();if(!r.ok)throw Error(d.error||'Не удалось выполнить действие.');return d}
async function run(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
async function login(){await run(async()=>{const [d,r]=await Promise.all([request('/api/control'),request('/api/admin')]);setConfig(d.draft);setPublished(d.published);setPhase(activePhase(d.draft));setRevision(d.revision);setReg(r);setSigned(true);setStatus('Пульт подключён. вы редактируете черновик.');setDirty(false)})}
function change(c:EventConfig){setConfig(c);setDirty(true);setStatus('Есть несохранённые изменения')}
function chooseMode(mode:Phase){
 setPhase(mode);
 if(config.mode===mode&&!config.scheduleEnabled)return;
 change({...config,mode,scheduleEnabled:false});
}
function sceneText(k:string,value:string){change({...config,scenes:{...config.scenes,[layoutPhase]:{...config.scenes[layoutPhase],[k]:value}}})}
async function save(publish=false){if(demo){setStatus('Демонстрация: изменения видны только в этом пульте.');setConfirmPublish(false);return}await run(async()=>{const d=await request('/api/control',{action:publish?'publish':'save',config,revision});setRevision(d.revision);setConfig(d.draft);setPublished(d.published);setDirty(false);setStatus(publish?'Настройки опубликованы. На открытых страницах они применятся при следующей проверке.':'Черновик сохранён. Сайт пока не изменился.');setConfirmPublish(false)})}
async function loadRows(after=0){await run(async()=>{if(demo){setRows([]);setStatus('В демонстрации персональные данные недоступны.');return}const d=await request('/api/control/export?after='+after+'&q='+encodeURIComponent(after?loadedQuery??'':query));if(!after)setLoadedQuery(query);setRows(after?[...rows,...d.rows]:d.rows);setNext(d.next)})}
async function resetRegistration(row:TicketRow){
 if(demo||busy)return;
 const confirmed=window.confirm(
  `Сбросить регистрацию участника ${row.first} ${row.last} (${row.email})?\n\n`+
  'Все его билеты будут аннулированы, а игровой прогресс сброшен. Для повторной регистрации потребуется новый код из письма.'
 );
 if(!confirmed)return;
 await run(async()=>{
  const result=await request('/api/control/reset-registration',{ticket:row.id,participant:row.participant});
  setRows(current=>current.filter(ticket=>ticket.participant!==row.participant));
  clearDraw();
  setAirMatch(null);
  setStatus(`Регистрация для ${row.email} сброшена. Аннулировано билетов: ${result.removedTickets}.`);
  const report=await request('/api/admin');
  setReg((current:typeof reg)=>current?{...current,counts:report.counts,mail:report.mail}:report);
 });
}
async function find(){
 await run(async()=>{
  setManualTicket(null);
  setMatches(null);
  const ids=drawnTicketIds(ticket);
  if(!ids.length)throw Error('Введите номер билета, например 1-111 или 11-111.');
  const results:TicketMatch[]=demo
   ? [{id:112,number:'1-111',name:'Имя Фамилия',agglomeration:'Демонстрационный участник',kind:'registration'}].filter(row=>ids.includes(row.id))
   : (await request('/api/control?drawn='+encodeURIComponent(ticket))).matches;
  setMatches(results);

 });
}
async function findAirTicket(){
 await run(async()=>{
  setAirMatch(null);
  if(demo){
   if(exactTicketId(airTicket)!==112)throw Error('Точный номер не найден. В демонстрации доступен билет 1-111.');
   setAirMatch({id:112,number:'1-111',name:'Имя Фамилия',agglomeration:'Демонстрационный участник',kind:'registration'});
   return;
  }
  setAirMatch(await request('/api/control?ticket='+encodeURIComponent(airTicket)));
 });
}
async function upload(file:File|undefined,target:(url:string)=>void){if(!file)return;await run(async()=>{if(demo)throw Error('Загрузка доступна после входа. В демонстрации можно указать ссылку.');const f=new FormData();f.set('file',file);const r=await fetch('/api/control/upload',{method:'POST',headers:{Authorization:studioAuthorization(key)},body:f});const d:any=await r.json();if(!r.ok)throw Error(d.error);target(d.url);setStatus('Файл загружен. Сохраните изменения.')})}
async function exportData(format:string){await run(async()=>{if(demo)throw Error('Войдите в пульт для выгрузки реальных данных.');cancel.current=new AbortController();let all:TicketRow[]=[],after=0;do{if(cancel.current.signal.aborted)throw Error('Экспорт отменён.');const d=await request('/api/control/export?after='+after);all.push(...d.rows);after=d.next||0;setStatus(`Получено ${all.length} билетов…`)}while(after);await exportTickets(format,all,setStatus,cancel.current.signal);setStatus('Выгрузка готова. Файлы переданы браузеру для скачивания.');cancel.current=null})}
const layoutPhase=homeLayoutPhase(phase);
const s=config.scenes[layoutPhase];
const modeStatus=<p aria-live="polite">
 {published&&<>На сайте <b>{published.scheduleEnabled?'по расписанию':phaseNames[published.mode]}</b>. </>}
 К публикации <b>{config.scheduleEnabled?'по расписанию':phaseNames[config.mode]}</b>.
</p>;
const unorderedSearch=<>
 <p id="drawn-guide">Введите группу и три выпавшие цифры, например 1-111. Порядок цифр не учитывается. Проверьте номер и выберите билет вручную.</p>
 <form className="control-search" onSubmit={e=>{e.preventDefault();void find()}}>
  <input placeholder="1-111" aria-label="Группа и выпавшие цифры" aria-describedby="drawn-guide" required disabled={busy} value={ticket}
   onChange={e=>{setTicket(e.target.value);setManualTicket(null);setMatches(null)}}/>
  <button data-ui-action="secondary" disabled={busy}><Search size={18}/>Найти билеты</button>
 </form>
 {matches&&<>
  <p role="status">{matches.length===0?'Совпадений среди выданных билетов нет.':`Найдено билетов: ${matches.length}. ${matches.length>1?'Выберите нужный билет.':''}`}</p>
  {matches.length>0&&<div className="control-table"><table>
   <thead><tr><th>Билет</th><th>Участник</th><th>Агломерация</th><th>За что выдан</th></tr></thead>
   <tbody>{matches.map(match=>{
    const number=match.number;
    return <tr key={match.id}><td><button type="button" data-ui-action="secondary" aria-pressed={manualTicket?.id===match.id}
     onClick={()=>setManualTicket(match)}>{number}</button></td><td>{match.name}</td><td>{match.agglomeration}</td>
     <td>{match.kind==='activity'?'За игру':'За регистрацию'}</td></tr>;
   })}</tbody>
  </table></div>}
 </>}
</>;

const roundSearch=<div className="prize-search">
 <form className="control-search" onSubmit={e=>{e.preventDefault();void searchRound()}}>
  <input aria-label="Выпавший номер билета" placeholder="Например, 4-867" required disabled={busy} value={round}
   onChange={e=>{setRound(e.target.value);setRoundResults(null)}}/>
  <button disabled={busy} data-ui-action="secondary"><Search size={18}/>Найти совпадения</button>
  {!!roundResults?.length&&<button type="button" disabled={busy} data-ui-action="secondary"
   title="Выгрузить результаты этого поиска в Excel" onClick={()=>void exportRound()}>
   <Download size={18}/>Выгрузить
  </button>}
 </form>
 {groups&&<>
  <div className="ticket-found" role="status">
   <span>Главный приз — полный номер</span>
   {groups.main?<><strong>{groups.main.number}</strong><b>{groups.main.name}</b><span>{groups.main.agglomeration}</span></>
    :<b>Билет {round.trim()} не выдан</b>}
  </div>
  {([['Дополнительный приз — две последние цифры',groups.two],['Массовый приз — только последняя цифра',groups.one]] as const).map(([title,list])=>
   <details key={title}>
    <summary>{title} ({list.length})</summary>
    {list.length?<ul>{list.map(row=><li key={row.number}>
     <b>{row.number}</b> · {row.name} {row.agglomeration}{list===groups.two&&row.number.endsWith(digits)?' · Совпали все три последние цифры':''}
    </li>)}</ul>:<p>Выданных билетов с таким совпадением нет.</p>}
   </details>)}
 </>}
</div>;
if(!signed)return <main className="control-login"><img src="/favicon.svg" alt="ИНВИТРО"/><small>НОВОГОДНИЙ ТЕЛЕЦЕНТР</small><h1>Вход в админку</h1><p>Настройте сайт, подготовьте эфир и сохраните его лучшие моменты.</p><form onSubmit={e=>{e.preventDefault();void login()}}><label>Пароль<input type="password" autoComplete="current-password" value={key} onChange={e=>setKey(e.target.value)} required maxLength={512}/></label><button data-ui-action="solid" disabled={busy}>Войти</button></form><a className="control-demo" href="/admin?demo=1">Посмотреть, как устроен пульт →</a><a href="/admin/guide">Инструкция для команды</a>{error&&<p role="alert">{error}</p>}</main>;
return <div className="control"><aside className="control-nav"><a className="control-logo" href="/"><img src="/favicon.svg" alt=""/><b>ТЕЛЕЦЕНТР<span>ПУЛЬТ КОМАНДЫ</span></b></a><nav>{tabs.filter(([id])=>!demo||id!=='metrika').map(([id,name,Icon])=><button data-ui-action="secondary" key={id} className={tab===id?'active':''} onClick={()=>setTab(id)}><Icon size={19}/>{name}</button>)}</nav><a href="/admin/guide" target="_blank"><BookOpen size={18}/>Как всё работает</a><button data-ui-action="secondary" onClick={()=>{setKey('');setSigned(false);setDemo(false);clearDraw();setUnordered(false);setTicket('');setRound('');setAirTicket('');setAirMatch(null)}}>Выйти из пульта</button><small>ИНВИТРО · НОВОГОДНИЙ ТЕЛЕЦЕНТР</small></aside><main className="control-main"><header className="control-top"><div><small>{demo?'ДЕМОНСТРАЦИЯ · БЕЗ ДОСТУПА К ДАННЫМ':'ПУЛЬТ КОМАНДЫ'}</small><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1></div>{tab!=='inbox'&&tab!=='metrika'&&<div><button data-ui-action="secondary" onClick={()=>setPreview(!preview)}><Eye size={17}/>Предпросмотр</button><button data-ui-action="secondary" disabled={busy} onClick={()=>void save()}><Save size={17}/>Сохранить</button><button data-ui-action="accent" className="primary" disabled={busy} onClick={()=>setConfirmPublish(true)}>Опубликовать</button></div>}</header>{demo&&tab!=='inbox'&&<div className="control-note">Можно менять тексты, блоки и режимы, открывать предпросмотр. Это учебный пульт: живой сайт и база не изменятся.</div>}{status&&tab!=='inbox'&&tab!=='metrika'&&<div className="control-status" role="status">{status}</div>}{error&&<div className="control-error" role="alert">{error}</div>}
{tab==='inbox'&&<Inbox authorization={studioAuthorization(key)} demo={demo}/>}
{tab==='metrika'&&!demo&&<MetrikaSettingsPanel authorization={studioAuthorization(key)}/>}
{tab==='scenes'&&<>{modeStatus}<p>Выберите режим, затем нажмите «Опубликовать». Ручной выбор отключает расписание.</p><div className="phase-tabs">{phases.map((p,i)=><button type="button" key={p} aria-label={phaseNames[p]} aria-pressed={config.mode===p&&!config.scheduleEnabled} className={config.mode===p&&!config.scheduleEnabled?'active':''} onClick={()=>chooseMode(p)}><span>0{i+1}</span><b>{phaseNames[p]}</b><small>{p==='before'?'Приглашаем и играем':p==='live'?'Та же главная · плеер эфира':'Повтор и итоги'}</small></button>)}</div><div className="control-columns"><section className="control-card"><small>ШАГ 1</small><h2>Что увидят посетители</h2><p>{phase==='live'?'Блоки и тексты общие с режимом «До эфира». В телевизоре открывается прямая трансляция.':`Включайте нужные блоки для режима «${phaseNames[phase]}».`}</p>{(Object.keys(blockNames) as Block[]).map(k=><label className="block-toggle" key={k}><span>{blockNames[k]}</span><input type="checkbox" role="switch" checked={s.blocks[k]} onChange={e=>change({...config,scenes:{...config.scenes,[layoutPhase]:{...s,blocks:{...s.blocks,[k]:e.target.checked}}}})}/></label>)}</section><section className="control-card"><small>ШАГ 2</small><h2>Нажмите на текст и исправьте</h2><p>Как в документе: выделите строку и напечатайте свою.</p>{([['title','Название первого экрана'],['intro','Подпись первого экрана'],['mediaTitle','Заголовок видео'],['mediaText','Подпись видео'],['radioTitle','Заголовок радио'],['radioText','Подпись радио'],['gamesTitle','Заголовок игр'],['ordersTitle','Заголовок стола заказов'],['ordersText','Подпись стола заказов'],['ticketTitle','Заголовок билетов'],['ticketText','Подпись билетов']] as const).map(([k,label])=><div className="editable-field" key={phase+k}><small>{label}</small><div role="textbox" aria-label={label} aria-multiline contentEditable suppressContentEditableWarning onBlur={e=>sceneText(k,e.currentTarget.innerText)} onInput={()=>setDirty(true)}>{s[k]}</div></div>)}</section></div><section className="control-card"><h2>Видео и радио</h2><p>Для анонса вставьте прямую HTTPS-ссылку на MP4. Для эфира и повтора подойдут MP4, HLS (.m3u8) или ссылка на плеер FaceCast из кода вставки (https://facecast.net/w/…).</p>{([['opener','Анонс до эфира'],['liveUrl','Прямая трансляция'],['replayUrl','Повтор шоу'],['radioUrl','Радиопоток']] as const).map(([k,label])=><label className="media-field" key={k}><span>{label}</span><input value={config[k]} onChange={e=>change({...config,[k]:e.target.value})} placeholder="https://…"/>{k!=='liveUrl'&&k!=='radioUrl'&&<label className="upload-button"><Upload size={16}/>Загрузить<input type="file" accept="video/mp4" onChange={e=>void upload(e.target.files?.[0],url=>change({...config,[k]:url}))}/></label>}</label>)}<small>Файлы до 30 МБ — сюда. Большие записи — в видеохранилище, затем вставьте прямую ссылку.</small></section></>}
{tab==='schedule'&&<><section className="control-card"><h2>Режим сайта</h2>{modeStatus}<p>Выберите режим. Кнопка «Опубликовать» применит его к посетителям без перезагрузки.</p><div className="phase-tabs">{phases.map(p=><button data-ui-action="secondary" className={config.mode===p&&!config.scheduleEnabled?'active':''} key={p} aria-pressed={config.mode===p&&!config.scheduleEnabled} onClick={()=>chooseMode(p)}>{phaseNames[p]}</button>)}</div><label className="block-toggle">Переключать по расписанию<input type="checkbox" role="switch" checked={config.scheduleEnabled} onChange={e=>change({...config,scheduleEnabled:e.target.checked})}/></label><div className="control-columns">{(['liveAt','afterAt'] as const).map((k,i)=><label key={k}>{i?'Начало режима повтора':'Начало прямого эфира'} · МСК<input type="datetime-local" value={new Date(Date.parse(config[k])+3*3600000).toISOString().slice(0,16)} onChange={e=>{if(e.target.value)change({...config,[k]:e.target.value+':00+03:00'})}}/></label>)}</div><p>Расписание работает по московскому времени. Задайте время окончания шоу самостоятельно: 15:00 сейчас — предварительное значение.</p><p>Ручной выбор режима отключает расписание. Так можно задержать начало или продлить эфир.</p></section><section className="control-card"><h2>Перед выходом в эфир</h2><ul><li>Проверьте ссылку трансляции в предпросмотре.</li><li>Проверьте звук и полный экран на телефоне.</li><li>Подготовьте экран vMix и найдите тестовый билет.</li><li>После шоу вставьте ссылку записи и опубликуйте итоги.</li></ul></section></>}
{tab==='tickets'&&<><section className="control-card"><h2>Поиск по выпавшему билету</h2>{roundSearch}</section><section className="control-card"><h2>Реестр участников и билетов</h2><p>Одна строка — один билет. У сотрудника может быть два билета. Экспорт включает весь реестр, независимо от поиска.</p><form className="control-search" onSubmit={e=>{e.preventDefault();void loadRows()}}><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Номер билета, последние 3 цифры, имя, фамилия или почта"/><button data-ui-action="secondary" disabled={busy}><Search size={18}/>Найти</button></form><div className="export-row">{['xlsx','pdf','json','csv','zip'].map(f=><button data-ui-action="secondary" key={f} disabled={busy||demo} onClick={()=>void exportData(f)}><Download size={16}/>{f==='zip'?'JPEG в ZIP':f.toUpperCase()}</button>)}{busy&&cancel.current&&<button data-ui-action="secondary" onClick={()=>cancel.current?.abort()}>Отменить выгрузку</button>}</div><p>ZIP создаётся частями по 200 билетов, чтобы браузер не зависал. Разрешите скачивание нескольких файлов. Работайте с большим реестром на компьютере.</p><div className="control-table"><table><thead><tr><th>Билет</th><th>Участник</th><th>Агломерация</th><th>Почта</th><th>За что выдан</th><th>Регистрация</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><button data-ui-action="secondary" onClick={()=>void ticketJPEG(r).then(b=>download(b,r.number+'.jpg'))}>{r.number}</button></td><td>{r.last} {r.first}</td><td>{r.agglomeration}</td><td>{r.email}</td><td>{r.kind==='activity'?'За игру':'За регистрацию'}</td>
 <td><button type="button" data-ui-action="secondary" disabled={busy||demo} onClick={()=>void resetRegistration(r)}>Сбросить регистрацию</button></td></tr>)}</tbody></table></div>{!rows.length&&<p>{loadedQuery===null?'Нажмите «Найти», чтобы загрузить реестр.':loadedQuery.trim()?'По этому запросу билеты не найдены.':'В реестре пока нет билетов.'}</p>}{next&&<button data-ui-action="secondary" onClick={()=>void loadRows(next)}>Ещё 250 билетов</button>}</section></>}
{tab==='winners'&&<><section className="control-card"><h2>Пьедестал главных призов</h2><p>Добавляйте только подтверждённых победителей. Имя и агломерация берутся из билета; почта на сайте не публикуется.</p><label>Поиск билета
 <select disabled={busy} value={unordered?'unordered':'round'} onChange={e=>{
  clearDraw();setUnordered(e.target.value==='unordered');setError('');
 }}>
  <option value="round">По выпавшему номеру и последним цифрам</option>
  <option value="unordered">В любом порядке внутри группы</option>
 </select>
</label>
{unordered?unorderedSearch:roundSearch}
<div className="control-columns"><label>Место<input type="number" min={1} max={100} value={place} onChange={e=>setPlace(+e.target.value)}/></label><label>Приз<input value={prize} maxLength={200} onChange={e=>setPrize(e.target.value)} placeholder="Например, путешествие"/></label><label>Фото победителя<input value={avatar} onChange={e=>setAvatar(e.target.value)} placeholder="HTTPS-ссылка или загрузите фото"/></label><label className="upload-button"><Upload size={17}/>Загрузить фото<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>void upload(e.target.files?.[0],setAvatar)}/></label></div><button data-ui-action="secondary" disabled={!found||!prize.trim()} onClick={()=>{if(!found)return;if(config.winners.some(w=>w.place===place&&w.ticket!==found.id)){setError('Это место уже занято. Измените место или удалите прежнего победителя.');return}change({...config,winners:[...config.winners.filter(w=>w.ticket!==found.id),{ticket:found.id,name:found.name,agglomeration:found.agglomeration,place,prize,avatar}]});clearDraw();setPrize('');setAvatar('')}}>Добавить на пьедестал</button></section><section className="control-card"><img className="podium-preview" src="/event-studio/winners-podium.webp" alt="3D-пьедестал"/>{config.winners.map(w=><div className="winner-edit" key={w.ticket}><b>{w.place}. {w.name}</b><span>{w.prize}</span><button data-ui-action="secondary" onClick={()=>change({...config,winners:config.winners.filter(v=>v.ticket!==w.ticket)})}>Убрать из итогов</button></div>)}<p>Список появится в режиме «После эфира» после публикации. Фото используйте с разрешения победителя.</p></section></>}
{tab==='air'&&<><section className="control-card"><h2>Билет в эфир</h2><p>Введите полный номер в порядке выпадения цифр, например 1-111. Проверьте владельца перед показом.</p><form className="control-search" onSubmit={e=>{e.preventDefault();void findAirTicket()}}>
 <input aria-label="Точный номер билета в эфир" placeholder="1-111" required disabled={busy} value={airTicket}
  onChange={e=>{setAirTicket(e.target.value);setAirMatch(null);setError('')}}/>
 <button data-ui-action="secondary" disabled={busy}><Search size={18}/>Найти точный билет</button>
</form>
{airMatch&&<div className="ticket-found"><strong>{airMatch.number}</strong><b>{airMatch.name}</b><span>{airMatch.agglomeration}</span></div>}<div className="export-row"><button data-ui-action="accent" className="primary" disabled={!airMatch||busy||demo} onClick={()=>{if(!airMatch)return;void run(async()=>{await request('/api/control',{action:'overlay',visible:true,ticket:airMatch.id});setStatus('Билет показан на экране vMix.')})}}><Play size={17}/>Показать в эфире</button><button data-ui-action="secondary" disabled={busy||demo} onClick={()=>void run(async()=>{await request('/api/control',{action:'overlay',visible:false});setStatus('Эфирная графика скрыта.')})}><Square size={17}/>Убрать с экрана</button></div></section><section className="control-card"><h2>Подключить экран к vMix</h2><ol><li>Создайте временную ссылку. Она действует 12 часов.</li><li>В vMix: Add Input → Web Browser. Вставьте ссылку, размер 1920×1080.</li><li>Используйте альфа-канал браузерного источника. Проверьте прозрачность на своём vMix.</li><li>Управляйте показом из этого пульта.</li></ol><button data-ui-action="secondary" onClick={()=>void run(async()=>{if(demo){setOverlay(location.origin+'/overlay?demo=1');return}setOverlay((await request('/api/control',{action:'overlayLink'})).url)})}>Создать ссылку экрана</button>{overlay&&<label>Ссылка только для команды<input readOnly value={overlay} onFocus={e=>e.target.select()}/><a href={overlay} target="_blank" rel="noreferrer">Открыть экран ↗</a></label>}<p>На прозрачном фоне выводятся номер, имя и агломерация. Скриншот рабочего стола не передаёт прозрачность — нужен браузерный источник.</p><a href="/overlay?demo=1" target="_blank">Посмотреть демонстрацию анимации ↗</a></section></>}
{tab==='settings'&&<section className="control-card"><h2>Открыть регистрацию</h2>{reg?<><div className="control-metrics"><b>{reg.counts.participants}<small>сотрудников</small></b><b>{reg.counts.tickets}<small>билетов</small></b></div><p>Регистрация {reg.config.open?'открыта':'закрыта'}. Почтовый сервис {reg.mailReady?'подключён':'ещё не подключён'}.</p><label>Количество групп<input type="number" min={reg.config.groups} max={99} value={reg.config.groups} onChange={e=>setReg({...reg,config:{...reg.config,groups:+e.target.value}})}/></label><p>По сохранённым настройкам ёмкость составляет {reg.counts.totalTickets} билетов, до {reg.counts.totalParticipants} сотрудников с резервом второго билета. Аннулировано номеров из действующих групп — {reg.counts.retired}.</p><div className="export-row"><button data-ui-action="secondary" onClick={()=>void run(async()=>setReg(await request('/api/admin',{action:'settings',groups:reg.config.groups,open:!!reg.config.open})))}>Сохранить ёмкость</button><button data-ui-action="secondary" disabled={!reg.config.open&&!reg.mailReady} onClick={()=>void run(async()=>setReg(await request('/api/admin',{action:'settings',groups:reg.config.groups,open:!reg.config.open})))}>{reg.config.open?'Закрыть регистрацию':'Открыть регистрацию'}</button></div><h3>Письма с билетами</h3>{reg.mail.results.map((m:any)=><p key={m.state}>{({pending:'В очереди',undelivered:'Не доставлено',sending:'Отправляются',sent:'Приняты почтовым сервисом'} as any)[m.state]}: {m.count}</p>)}<button data-ui-action="secondary" disabled={!reg.mailReady} onClick={()=>void run(async()=>setReg(await request('/api/admin',{action:'retryMail'})))}>Повторить отправку очереди</button></>:<p>После входа здесь доступны регистрация, количество участников и очередь писем.</p>}<p>Закрытие регистрации не удаляет кабинеты. Игры остаются доступны; максимум — два билета на человека.</p></section>}
{preview&&<section className="control-preview"><header><b>Предпросмотр · {phaseNames[phase]}</b><select aria-label="Режим только для предпросмотра" value={phase} onChange={e=>setPhase(e.target.value as Phase)}>{phases.map(p=><option key={p} value={p}>{phaseNames[p]}</option>)}</select><button data-ui-action="secondary" onClick={()=>setDevice(device==='desktop'?'mobile':'desktop')}>{device==='desktop'?'Показать телефон':'Показать компьютер'}</button><button data-ui-action="secondary" onClick={()=>setPreview(false)}>Закрыть</button></header><iframe ref={frame} src="/?preview=1" title="Предпросмотр сайта" style={{width:device==='mobile'?390:'100%'}} onLoad={sendPreview}/></section>}
{confirmPublish&&<div className="control-confirm" role="dialog" aria-modal="true" aria-label="Публикация настроек"><div><h2>Применить к сайту?</h2><p>{config.scheduleEnabled?'Режимы будут переключаться по расписанию.':`Посетители увидят режим «${phaseNames[config.mode]}».`} Тексты, видео, блоки и итоги будут обновлены.</p><button data-ui-action="accent" className="primary" disabled={busy} onClick={()=>void save(true)}>Опубликовать настройки</button><button data-ui-action="secondary" onClick={()=>setConfirmPublish(false)}>Вернуться к проверке</button></div></div>}
</main></div>}
