'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowDownWideNarrow,ArrowUpNarrowWide,ChevronLeft,ChevronRight,Headphones,Mail,MessageCircle,Music2,Paperclip,RefreshCw,X} from 'lucide-react';
import {filters,pageSize,sections,type InboxPage,type Section} from '@/lib/broadcast/inbox';
import {demoPage} from './demo';
import './inbox.css';

const icons={greetings:MessageCircle,orders:Music2,postcards:Mail,messages:Headphones,files:Paperclip};
const deliveryLabels={undelivered:'Не доставлено',sent:'Отправлено',sending:'Отправляется',queued:'В очереди'};
const date=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
const headings={greetings:'Кому и что передать',orders:'Исполнитель и песня',postcards:'Получатель',messages:'Обращение',files:'Файл'};

function Attachment({id,authorization}:{id:string,authorization:string}){
  const [opened,setOpened]=useState(false);
  const [file,setFile]=useState<{url:string,type:string}|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!opened)return;
    const controller=new AbortController();
    let url:string|undefined;
    async function load(){
      const response=await fetch('/api/studio?media='+encodeURIComponent(id),{headers:{Authorization:authorization},signal:controller.signal});
      if(!response.ok)throw Error('Не удалось получить материал.');
      const blob=await response.blob();
      if(controller.signal.aborted)return;
      url=URL.createObjectURL(blob);
      setFile({url,type:blob.type});
    }
    load().catch(()=>{if(!controller.signal.aborted)setError('Вложение недоступно. Закройте его и попробуйте снова.')});
    return ()=>{controller.abort();if(url)URL.revokeObjectURL(url)};
  },[opened,id,authorization]);
  return <div className="inbox-attachment">
    <button type="button" aria-expanded={opened} onClick={()=>{setOpened(!opened);setError('');setFile(null)}}>
      {opened?<X size={16}/>:<Paperclip size={16}/>}{opened?'Закрыть':'Открыть вложение'}
    </button>
    {error&&<span role="alert">{error}</span>}
    {opened&&!file&&!error&&<span role="status">Загрузка…</span>}
    {opened&&file&&<>
      {file.type.startsWith('image/')?<img src={file.url} alt="Материал участника"/>:
        file.type.startsWith('video/')?<video src={file.url} controls/>:<audio src={file.url} controls/>}
      <a href={file.url} download="invitro-media">Скачать файл</a>
    </>}
  </div>;
}

export default function Inbox({authorization,demo=false}:{authorization:string,demo?:boolean}){
  const panel=useRef<HTMLElement>(null);
  const [section,setSection]=useState<Section>('greetings');
  const [filter,setFilter]=useState('all');
  const [oldest,setOldest]=useState(false);
  const [page,setPage]=useState(0);
  const [revision,setRevision]=useState(0);
  const [result,setResult]=useState<{key:string,data:InboxPage}|null>(null);
  const [failure,setFailure]=useState<{key:string,text:string}|null>(null);
  const [sending,setSending]=useState('');
  const [notice,setNotice]=useState('');
  const query=new URLSearchParams({section,filter,sort:oldest?'oldest':'newest',page:String(page)}).toString();
  const key=query+'#'+revision;
  const data=demo?demoPage(section,filter,oldest):result?.key===key?result.data:null;
  const counts=data?.counts??result?.data.counts;
  const error=failure?.key===key?failure.text:'';
  const loading=!data&&!error;

  useEffect(()=>{
    if(demo)return;
    const controller=new AbortController();
    async function load(){
      const response=await fetch('/api/studio?'+query,{headers:{Authorization:authorization},cache:'no-store',signal:controller.signal});
      const body=await response.json() as InboxPage & {error?:string};
      if(!response.ok)throw Error(body.error||'Не удалось загрузить заявки.');
      if(controller.signal.aborted)return;
      const lastPage=Math.max(0,Math.ceil(body.total/pageSize)-1);
      if(page>lastPage){setPage(lastPage);return}
      setFailure(null);
      setResult({key,data:body});
    }
    load().catch(e=>{
      if(controller.signal.aborted)return;
      setResult(null);
      setFailure({key,text:e.message});
    });
    return ()=>controller.abort();
  },[authorization,demo,key,page,query]);

  async function send(id:string){
    if(demo||sending||!data?.mailReady)return;
    setSending(id);setNotice('');
    try{
      const response=await fetch('/api/studio',{method:'POST',headers:{Authorization:authorization,'Content-Type':'application/json'},body:JSON.stringify({id})});
      const body=await response.json() as {delivery?:string,error?:string};
      if(!response.ok)throw Error(body.error||'Не удалось отправить письмо.');
      setNotice(body.delivery==='undelivered'?'Не доставлено. Проверьте адрес получателя.':body.delivery==='sent'?'Письмо передано почтовому сервису.':'Письмо ещё не отправлено. Проверьте статус отправки.');
      setRevision(n=>n+1);
    }catch(e){setNotice((e as Error).message)}finally{setSending('')}
  }

  function goToPage(index:number){
    setPage(index);
    panel.current?.scrollIntoView({block:'start'});
  }
  function category(id:Section){
    const Icon=icons[id];
    return <button key={id} type="button" aria-pressed={section===id}
      onClick={()=>{
        if(id===section)return;
        setSection(id);
        setPage(0);
        setFilter('all');
        setNotice('');
        if(panel.current && panel.current.getBoundingClientRect().top<0)panel.current.scrollIntoView();
      }}>
      <Icon size={20}/><span>{sections[id]}</span><b>{counts?.[id]??'—'}</b>
    </button>;
  }
  return <section ref={panel} className="inbox" aria-label="Заявки участников">
    <div className="inbox-tabs" role="group" aria-label="Категории заявок">
      {category('greetings')}{category('orders')}{category('postcards')}
    </div>
    <div className="inbox-panel">
      <div className="inbox-tools">
        <h2>{sections[section]}</h2>
        <select aria-label="Фильтр заявок" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}>
          {Object.entries(filters[section]).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>
        <button type="button" onClick={()=>{setOldest(!oldest);setPage(0)}}>
          {oldest?<ArrowUpNarrowWide size={17}/>:<ArrowDownWideNarrow size={17}/>}{oldest?'Сначала старые':'Сначала новые'}
        </button>
        <button type="button" disabled={loading} aria-label="Обновить заявки" title="Обновить заявки"
          onClick={()=>{setPage(0);setRevision(n=>n+1);setNotice('')}}><RefreshCw size={17}/></button>
      </div>
      {section==='postcards'&&<p className="inbox-note">Личные поздравления скрыты. Статус «Отправлено» означает, что почтовый сервис принял письмо.</p>}
      {section==='postcards'&&notice&&<p role="status" className="inbox-note">{notice}</p>}
      {error&&<p className="inbox-empty" role="alert">{error}</p>}
      {loading&&<p className="inbox-empty" role="status">Загружаем заявки…</p>}
      {data&&(!data.total?<p className="inbox-empty" role="status">{filter==='all'?'В этом разделе пока нет заявок.':'По этому фильтру ничего не найдено.'}</p>:<>
        <table className={'inbox-list inbox-'+section}>
          <thead><tr><th>Дата, МСК</th><th>От кого</th><th>{headings[section]}</th>{section==='postcards'&&<th>Статус</th>}</tr></thead>
          <tbody>{data.rows.map(row=><tr key={row.id}>
            <td><time dateTime={new Date(row.created).toISOString()}>{date.format(row.created)}</time></td>
            <td><strong>{row.sender||'Участник'}</strong>{row.details&&<span>{row.details}</span>}</td>
            <td>
              {row.track&&<strong>{row.track}</strong>}
              {section==='messages'&&<span>{row.kind==='organizers'?'Организаторам':'Техподдержка'}</span>}
              {row.recipient&&<strong>{row.recipient}</strong>}
              {row.email&&<span>{row.email}</span>}
              {row.body&&<div className="inbox-body">{section==='orders'?'Посвящается — ':''}{row.body}</div>}
              {row.media&&(demo?<span>Вложение · демо</span>:<Attachment key={row.media} id={row.media} authorization={authorization}/>)}
            </td>
            {section==='postcards'&&<td>
              {row.delivery&&<span className={'inbox-badge '+row.delivery}>{deliveryLabels[row.delivery]}</span>}
              {row.delivery==='queued'&&!demo&&<button type="button" disabled={!data.mailReady||!!sending}
                title={data.mailReady?'Отправить открытку':'Почтовый сервис не подключён'} onClick={()=>void send(row.id)}>
                {sending===row.id?'Отправляем…':'Отправить письмо'}
              </button>}
            </td>}
          </tr>)}</tbody>
        </table>
        <div className="inbox-pages">
          <span role="status">{page*pageSize+1}–{page*pageSize+data.rows.length} из {data.total}</span>
          {data.total>pageSize&&<>
            <button type="button" disabled={!page} onClick={()=>goToPage(page-1)}><ChevronLeft size={16}/>Назад</button>
            <button type="button" disabled={(page+1)*pageSize>=data.total} onClick={()=>goToPage(page+1)}>Далее<ChevronRight size={16}/></button>
          </>}
        </div>
      </>)}
    </div>
    <div className="inbox-extra" role="group" aria-label="Другие материалы">{category('messages')}{category('files')}</div>
  </section>;
}
