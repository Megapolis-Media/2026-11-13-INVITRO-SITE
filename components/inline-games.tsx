'use client';
import {useEffect,useRef,useState} from 'react';
import type {Participant} from '@/lib/participant/client';
import type {GameRound} from '@/lib/games/types';
import {ArrowUpRight,ArrowRight,RotateCw,Play,Square} from 'lucide-react';
import CardMechanism from './card-mechanism';

import PostcardComposer from './postcard-composer';
import SubmissionSignIn from './submission-sign-in';
import {useMelodyClip} from './use-melody-clip';
import './game-studios.css';
const studios=[{id:'yak',name:'Поле чудес',hint:'Угадайте 14 слов по подсказкам.',action:'Крутить барабан'},{id:'pelsh',name:'Угадай мелодию',hint:'Узнайте 10 песен по аудиофрагменту.',action:'Узнать с первых нот'},{id:'mail',name:'Утренняя почта',hint:'Скажите коллегам самое тёплое.',action:'Создать открытку'}];
// One ID per loaded page, including when a second tab uses the same account.
let gamePageId: string|undefined;

function Scene({name,moving=false}:{name:string,moving?:boolean}){const ref=useRef<HTMLVideoElement>(null),[allowed,setAllowed]=useState(false);useEffect(()=>{const q=matchMedia('(prefers-reduced-motion: reduce)');setAllowed(!q.matches);const change=()=>setAllowed(!q.matches);q.addEventListener('change',change);return()=>q.removeEventListener('change',change)},[]);useEffect(()=>{const v=ref.current;if(!v)return;const sync=()=>{if(moving&&allowed&&!document.hidden)void v.play().catch(()=>{});else v.pause()};sync();document.addEventListener('visibilitychange',sync);return()=>{v.pause();document.removeEventListener('visibilitychange',sync)}},[moving,allowed]);return <div className="game-scene"><img src={`/games-v2/${name}.webp`} alt=""/>{['yak','pelsh'].includes(name)&&allowed&&<video ref={ref} src={`/games-v2/${name}-loop.mp4`} poster={`/games-v2/${name}.webp`} muted loop playsInline preload="none" aria-hidden="true"/>}</div>}
export default function InlineGames({profile,onProfile,onAudio,onRegister,studio,title='ваш выход.\nваша игра.'}:{studio?:'yak'|'pelsh';title?:string;profile:Participant|null,onProfile:(p:Participant)=>void,onAudio:()=>void;onRegister:()=>void}){
const [noteCount,setNoteCount]=useState(7);
const [replaying, setReplaying] = useState(false);
const progress=profile?.gameProgress;
function completed(id: string) {
 const score = id === 'yak' || id === 'pelsh' ? progress?.[id] : undefined;
 return !!score && score.total > 0 && score.solved === score.total;
}
const [resumeRoundId,setResumeRoundId]=useState<string|null>(null);
const [ballDismissed,setBallDismissed]=useState(false);
const [totals,setTotals]=useState<{yak:number,pelsh:number}|null>(null);
const [game,setGame]=useState<string>(studio||''),[round,setRound]=useState<GameRound|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[spinning,setSpinning]=useState(false),[playing,setPlaying]=useState(false);const audio=useRef<HTMLAudioElement>(null),stage=useRef<HTMLDivElement>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),requestSeq=useRef(0),profileRef=useRef(profile);profileRef.current=profile;
const clip = useMelodyClip(game === 'pelsh' && round && !round.finished
  ? round.clips?.[noteCount - 1] ?? round.audio : undefined, round?.id);
const [startingAudio, setStartingAudio] = useState(false);
const [heardClip, setHeardClip] = useState<string>();
const playRequest = useRef(0);
const canAnswerMelody = !!clip.source && heardClip === clip.source;

useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);audio.current?.pause();requestSeq.current++;playRequest.current++},[]);
function stop(){playRequest.current++;audio.current?.pause();setStartingAudio(false);setPlaying(false);setSpinning(false);if(timer.current)clearTimeout(timer.current)}
async function request(body:Record<string,unknown>){const seq=++requestSeq.current;setBusy(true);setMessage('');setResumeRoundId(null);try{const r=await fetch('/api/games',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,practiceSession:gamePageId??=crypto.randomUUID()})});const v:any=await r.json();if(seq!==requestSeq.current)return;if(!r.ok){
  if(r.status===409 && v.resumeRoundId){setResumeRoundId(v.resumeRoundId);return}
  throw Error(v.error||'Не удалось загрузить игру. Повторите попытку.');
 }setRound(v.round);setTotals(v.totals);
 if(v.profile){
  const previous=profileRef.current;
  onProfile(v.profile);
  const issued=v.profile.tickets.some((t:{kind:string})=>t.kind==='activity')&&!previous?.tickets.some(t=>t.kind==='activity');
  if(issued){window.dispatchEvent(new Event('lottery:changed'));setMessage('Обе игры пройдены! Второй билет уже в вашем кабинете.')}
  else if(v.round.solved)setMessage('Верно! Задание пройдено.');
 }
 if(v.round.finished){stop()}else if(body.action==='answer')setMessage('Пока не совпало. Послушайте ещё раз.')}catch(e){if(seq===requestSeq.current)setMessage((e as Error).message)}finally{if(seq===requestSeq.current)setBusy(false)}}
// Only clear the floating navigation while the game is actually on screen.
useEffect(()=>{
 const room=stage.current;
 if(!room || studio || !('IntersectionObserver' in window))return;
 const observer=new IntersectionObserver(([entry])=>{
   room.toggleAttribute('data-in-view',entry.isIntersecting);
 },{rootMargin:'-60px 0px -80px'});
 observer.observe(room);
 return ()=>observer.disconnect();
},[game,studio]);

function showRoom(){
 stage.current?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
}
function closeRoom(){
 const card=stage.current?.parentElement?.querySelector<HTMLButtonElement>('.studio-card.selected');
 stop();
 requestSeq.current++;
 setGame('');
 setBusy(false);
 if(card && matchMedia('(max-width: 760px)').matches){
   card.focus({preventScroll:true});
   card.scrollIntoView({block:'center'});
 }
}
function open(id:string) {
 if(id===game){showRoom();return}
 stop();
 requestSeq.current++;
 setGame(id);
 setReplaying(false);
 setResumeRoundId(null);
 setNoteCount(7);
 setBallDismissed(false);
 setRound(null);
 setMessage('');
 setBusy(false);
 if (id !== 'mail' && !completed(id)) void request({action:'start',game:id});
 setTimeout(showRoom,80);
}
function next(){if(!studio && matchMedia('(max-width: 760px)').matches)showRoom();stop();setBallDismissed(false);setNoteCount(7);setRound(null);void request({action:'start',game})}
async function listen() {
 const player = audio.current;
 if (!round || round.finished || busy) return;
 if (clip.failed || player?.error) { setMessage(''); clip.retry(); return; }
 if (!player || startingAudio) return;
 if (playing) { stop(); return; }

 const request = ++playRequest.current;
 setStartingAudio(true);
 setMessage('');
 onAudio();
 try {
  if (player.currentTime > 0) player.currentTime = 0;
  await player.play();
 } catch {
  if (request !== playRequest.current || player !== audio.current) return;
  setHeardClip(undefined);
  setPlaying(false);
  setMessage('Не удалось включить звук. Попробуйте ещё раз.');
 } finally {
  if (request === playRequest.current && player === audio.current) setStartingAudio(false);
 }
}

function chooseNoteCount(count: number) {
 if (count === noteCount) return;
 stop();
 setMessage('');
 setHeardClip(undefined);
 setNoteCount(count);
}

const listenLabel = playing ? 'Стоп' : startingAudio ? 'Включаем звук…' : clip.loading
 ? 'Загружаем звук…' : clip.failed ? 'Повторить загрузку звука' : 'Слушать мелодию';
useEffect(()=>{
 let live=true;
 if(studio){if(!completed(studio))void request({action:'start',game:studio})}
 else void fetch('/api/games').then(r=>r.ok?r.json() as Promise<{totals:{yak:number,pelsh:number}}>:null).then(data=>{if(live&&data?.totals)setTotals(data.totals)}).catch(()=>{});
 return ()=>{live=false};
 // A studio dialog starts once per opening.
 // eslint-disable-next-line react-hooks/exhaustive-deps
},[studio]);
const active=studios.find(s=>s.id===game);
const canNameLetter = game === 'yak' && !!round && !round.finished;
const practiceFinished=!!(round?.guest&&round.finished);
const hasTicket=profile?.tickets.some(t=>t.kind==='activity');
const key=game==='pelsh'?'pelsh':'yak';
const otherGame = key === 'yak' ? 'pelsh' : 'yak';
const gameComplete = (game === 'yak' || game === 'pelsh') && !round?.guest && !replaying &&
 (completed(game) || (!!round?.played && round.played === totals?.[key]));
const total = totals?.[key] ?? progress?.[key].total;
const countLabel=(id:string)=>{if(id!=='yak'&&id!=='pelsh')return 'Ваше поздравление';const total=progress?.[id].total??totals?.[id];return total===undefined?'':`Пройдено ${progress?.[id].solved??(game===id?round?.played:0)??0} из ${total}`};
return <section className="ny-section ny-games game-studios" id={studio?undefined:'games'} data-active-game={game} data-ball-dismissed={ballDismissed}>{!studio&&<><div className="studio-heading"><div><h2 style={{whiteSpace:'pre-line'}}>{title}</h2><p>Пройдите все задания в обеих играх — «Поле чудес» и&nbsp;«Угадай&nbsp;мелодию», — чтобы получить второй билет.<br/>А в&nbsp;«Утренней почте» можно создать персональную новогоднюю открытку для коллег!</p></div>{hasTicket&&<div className="studio-score">Второй билет уже у вас</div>}</div>
<div className="studio-cards">{studios.map((s,i)=><button key={s.id} className={'studio-card '+(game===s.id?'selected':'')} onClick={()=>open(s.id)} aria-expanded={game===s.id} aria-controls="inline-game"><div className="studio-card-picture" data-mechanism={s.id}><img src={s.id==='mail'?'/games-v2/mail-empty.png':`/games-v2/${s.id}.webp`} alt={s.id==='yak'?'Объёмный голубой барабан без букв':s.id==='pelsh'?'Голубая пластинка, микрофон и наушники':'Новогодний телевизор и конверт'} loading="lazy"/><CardMechanism kind={s.id}/><span className="studio-card-number">0{i+1}</span><span className="studio-card-count">{countLabel(s.id)}</span></div><div className="studio-card-copy"><h3>{s.name}</h3><p>{s.hint}</p><span data-ui-action="secondary">{s.action}</span></div></button>)}</div>
</>}{game&&<div className="game-room" id="inline-game" ref={stage}><header><div><h3>{active?.name}</h3></div>{!studio&&<button data-ui-action="icon" className="game-close" aria-label="Закрыть игру" onClick={closeRoom}>×</button>}</header>
<div className="game-room-body"><div className={'game-world '+(playing?'is-playing':'')} style={{'--scene-image':`url(/games-v2/${game}.webp)`} as React.CSSProperties}><Scene name={game} moving={game==='yak'?spinning:playing}/>{!practiceFinished&&!gameComplete&&<div className="game-world-bottom"><span className="game-live" role="status"><i/>{playing?'ЗВУЧИТ МЕЛОДИЯ':canNameLetter && ballDismissed?'Назовите букву':spinning?'БАРАБАН ВРАЩАЕТСЯ':'ваш ход'}</span>{game==='yak'&&<button data-ui-action="solid" className="game-mechanical-button" disabled={spinning} onClick={()=>{setBallDismissed(true);setSpinning(true);timer.current=setTimeout(()=>setSpinning(false),6000)}}><RotateCw size={18}/>{spinning?'Крутим…':'Крутить барабан'}</button>}{game==='pelsh'&&<button data-ui-action="solid" className="game-mechanical-button" type="button" disabled={!round||busy||startingAudio||clip.loading} onClick={()=>void listen()}>{playing?<Square size={16}/>:<Play size={16}/>} {listenLabel}</button>}</div>}{game==='pelsh'&&<div className={'game-meter '+(playing?'active':'')} aria-hidden="true">{Array.from({length:24},(_,i)=><i key={i} style={{animationDelay:`-${i*.13}s`,height:`${14+(i*17)%47}px`}}/>)}</div>}</div>
<div className="game-console">{game==='mail'?(profile?<PostcardComposer profile={profile}/>:<SubmissionSignIn onSignIn={onRegister} message="Чтобы отправить открытку, войдите в «Мой билет»" buttonLabel="Мой билет" pulse/>):gameComplete?<section className="game-practice-result" aria-label="Результат игры">
 <div role="status">
  <h4>Поздравляем! Вы прошли «{active?.name}»!</h4>
  <p>{key==='yak'?`Все ${total} слов разгаданы!`:`Все ${total} мелодий угаданы!`}</p>
  {round?.solved && round.answer && <p>Последний ответ — {round.answer}.</p>}
  {hasTicket && <p>Второй билет уже у вас.</p>}
 </div>
 {completed(otherGame) || hasTicket
  ? <button type="button" data-ui-action="accent" className="ny-button" onClick={onRegister}>Мой билет <ArrowRight size={18}/></button>
  : <button type="button" data-ui-action="accent" className="ny-button" onClick={()=>open(otherGame)}>
     {otherGame==='yak'?'Поле чудес':'Угадай мелодию'} <ArrowRight size={18}/>
    </button>}
 <button type="button" data-ui-action="secondary" onClick={()=>{setReplaying(true);next()}}>
  <RotateCw size={16}/> Сыграть ещё раз
 </button>
</section>:practiceFinished?<section className="game-practice-result" aria-label="Результат тренировки">
 <div role="status"><h4>{round?.solved?'Верно! Это была тренировка.':'Тренировка завершена.'}</h4><p>Для участия войдите в «Мой билет».</p></div>
 <button type="button" data-ui-action="accent" className="ticket-cta" onClick={onRegister}>Войти в «Мой билет» <ArrowRight size={18}/></button>
</section>:!round&&resumeRoundId?<div className="game-loading">
 <div role="status"><h4>Задание уже открыто в другой вкладке</h4></div>
 <button data-ui-action="solid" className="ny-button" onClick={()=>void request({action:'resume',roundId:resumeRoundId})}>Продолжить открытый раунд</button>
 <button data-ui-action="secondary" onClick={next}>Проверить свободные задания</button>
</div>:!round?<div className="game-loading" role="status"><span className="ny-kicker">{busy?'ГОТОВИМ СТУДИЮ':'СВЯЗЬ СО СТУДИЕЙ'}</span><h4>{busy?'Сейчас ваш выход…':'Попробуем ещё раз?'}</h4>{!busy&&<button data-ui-action="solid" className="ny-button" onClick={next}>Загрузить задание</button>}</div>:<><div className="game-round-meta">{round.category&&round.category!=='Телецентр'&&<span>{round.category}</span>}{game==='pelsh'&&<span>Мелодия {round.cueNumber} из {totals?.pelsh}</span>}<b>{countLabel(key)}</b></div><h4>{round.hint}</h4>{game==='yak'?<><div className="game-word-board" aria-label={'Слово: '+round.mask} style={{'--word-length':Math.max(...round.mask.split(/[ -]/).map(w=>w.length))} as React.CSSProperties}>{round.mask.split(/([ -])/).map((part,pi)=>/[ -]/.test(part)?<span className="word-gap" key={pi}>{part==='-'?'—':''}</span>:<span className="word-group" key={pi}>{[...part].map((l,i)=><span className={'letter-tile '+(l!=='•'?'revealed':'')} key={i}><span>{l==='•'?'':l}</span></span>)}</span>)}</div><p className="game-help">{round.finished?round.solved?'Слово открыто!':'В следующий раз получится.':`${ballDismissed?'Ошибок':'Выберите букву · ошибок'} ${round.attempts} из 6`}</p><div className="game-keyboard">{'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'.split('').map(l=><button data-ui-action="key" key={l} disabled={busy||round.finished||round.letters.includes(l)} className={round.letters.includes(l)?'used':''} onClick={()=>void request({action:'letter',roundId:round.id,letter:l})}>{l}</button>)}</div></>:<>{clip.source && <audio key={clip.source} ref={audio} src={clip.source} preload="auto"
 onPlaying={event=>{
  if (event.currentTarget !== audio.current) return;
  setPlaying(true);
  setHeardClip(event.currentTarget.src);
 }}
 onEnded={event=>{if(event.currentTarget===audio.current)setPlaying(false)}}
 onPause={event=>{if(event.currentTarget===audio.current)setPlaying(false)}}
 onError={event=>{
  if(event.currentTarget!==audio.current)return;
  setPlaying(false);
  setHeardClip(undefined);
  setMessage('Не удалось воспроизвести фрагмент. Попробуйте ещё раз.');
 }}/>}<fieldset className="game-note-bid"><legend>Со скольких нот угадаете?</legend><div>{Array.from({length:7},(_,i)=>i+1).map(n=><button type="button" key={n} aria-label={n+' '+(n===1?'нота':n<5?'ноты':'нот')} aria-pressed={n===noteCount} onClick={()=>chooseNoteCount(n)}>{n}</button>)}</div></fieldset>
 {!round.finished && !canAnswerMelody && <p className="game-help">Сначала включите мелодию, затем выберите ответ.</p>}
 <div className="game-options">{round.choices?.map((c,i)=><button type="button" data-ui-action="option" key={c.id}
  disabled={busy||round.finished||!canAnswerMelody}
  onClick={()=>{if(canAnswerMelody)void request({action:'answer',roundId:round.id,answer:c.id})}}><span>0{i+1}</span>{c.title}<b><ArrowUpRight size={18}/></b></button>)}</div>{round.finished&&<p className="game-help">{round.solved?'Верно!':'Это была мелодия:'} {round.answer}</p>}</>}
<div className="game-console-footer"><span>{round.guest?'Тренировочный раунд':replaying?'Повторная игра':'Прогресс сохранён в кабинете'}</span>{!round.guest&&<button data-ui-action="secondary" className="game-next" disabled={busy} onClick={next}>{round.finished?'Следующий раунд':'Другое задание'} <ArrowRight size={15}/></button>}</div>{round.guest&&<small>Для участия войдите через «Мой билет» и пройдите все задания обеих игр.</small>}</>}{!gameComplete&&(message||clip.failed)&&<p className="game-message" role="status">{clip.failed?'Не удалось загрузить мелодию. Повторите загрузку.':message}</p>}</div></div></div>}
</section>}
