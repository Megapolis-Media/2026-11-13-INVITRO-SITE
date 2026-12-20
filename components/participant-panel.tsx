'use client';
import {useEffect,useState} from 'react';
import {api,type Participant} from '@/lib/participant/client';
import {hasCompletedBothGames} from '@/lib/games/types';
import {AGGLOMERATIONS} from '@/lib/participant/agglomerations';
import Ticket3D from './ticket-3d';

function DocumentLink({href,children}:{href:string,children:string}){
 return <a href={href} target="_blank" rel="noopener noreferrer"
  style={{textDecoration:'underline',textUnderlineOffset:'0.15em'}}>{children}</a>;
}

export default function ParticipantPanel({profile,onChange,onWalk}:{profile:Participant|null,onChange:(p:Participant|null)=>void,onWalk:()=>void}){
 const [step,setStep]=useState('email'),[email,setEmail]=useState(''),[code,setCode]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[arrival,setArrival]=useState(false),[edit,setEdit]=useState(false),[message,setMessage]=useState('');
 async function task(fn:()=>Promise<void>){setError('');setMessage('');setBusy(true);try{await fn()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const [retryAt,setRetryAt]=useState(0),[remaining,setRemaining]=useState(0);
 const [personalDataConsent,setPersonalDataConsent]=useState(false);
 useEffect(()=>{
  if(!retryAt) return;
  const timer = window.setInterval(()=>{
   const seconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
   setRemaining(seconds);
   if (!seconds) window.clearInterval(timer);
  },1000);
  return ()=>window.clearInterval(timer);
 },[retryAt]);
 async function requestCode() {
  const result = await api('code',{email,personalDataConsent});
  const seconds = result.retryAfter ?? 60;
  setRemaining(seconds);
  setRetryAt(Date.now() + seconds * 1000);
  if (result.sent) setCode('');
  setStep('code');
  setMessage(result.sent ? 'Код отправлен на '+email.trim()+'.' : 'Код для этого адреса уже запрошен. Введите его, когда придёт письмо.');
 }
 function changeEmail() {
  setPersonalDataConsent(false);
  setStep('email');
  setCode('');
  setError('');
  setMessage('');
  setRetryAt(0);
  setRemaining(0);
 }
 if(!profile)return <form className="form participant-auth" onSubmit={e=>{
  e.preventDefault();
  void task(async()=>{
   if(step==='email') await requestCode();
   else {
    const participant = await api('verify',{email,code});
    changeEmail();
    onChange(participant);
    setArrival(true);
   }
  });
 }}>
  <p>Второй билет можно заработать, пройдя все задания зимних игр — «Угадай мелодию» и «Поле чудес». Все номера будут в разделе «Мой билет».</p>
  <div className="auth-password-notice"><p>Билет привязывается к адресу почты. Используйте свой личный рабочий адрес. Общая или групповая почта для регистрации не подходит.</p><p>Вход без пароля, по одноразовому коду из письма. После выхода из кабинета запросите новый код для входа.</p></div>
  <label>Ваш персональный рабочий адрес<input type="email" required autoComplete="email" value={email} disabled={busy||step==='code'} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label>
  {step==='code'&&<>
   {message&&<p role="status">{message}</p>}
   <label>Код из письма<input className="otp-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))} placeholder="000000"/></label>
   <small>Код действует 10 минут. Проверьте также папку «Спам».</small>
  </>}
  {error&&<p role="alert" className="form-error">{error}</p>}
  {step==='email'&&<label className="check-line">
   <input type="checkbox" required checked={personalDataConsent} disabled={busy} onChange={e=>setPersonalDataConsent(e.target.checked)}/>
   <span>Я даю <DocumentLink
    href="https://www.dropbox.com/scl/fi/uslbbgn7c04cye0r1xtoc/.docx?rlkey=vd2z3vndv2gbwyvcvvsoizbxz&dl=0"
   >согласие на обработку персональных данных</DocumentLink></span>
  </label>}
  <button data-ui-action="accent" className="button primary" disabled={busy || (step === 'email' && !personalDataConsent)}>{busy?'Подождите…':step==='email'?'Получить код на почту':'Подтвердить почту'}</button>
  {step==='email'?<small>
   Продолжая вход, я соглашаюсь с <DocumentLink
    href="https://www.dropbox.com/scl/fi/m2coy90ukmcao4wffrrzu/_-_.docx?rlkey=718rct2ubngx4d0mjnqhxk9w9&dl=0"
   >Политикой конфиденциальности</DocumentLink> и <DocumentLink
    href="https://www.dropbox.com/scl/fi/bwfds6n5qdmh57ln2c2u9/1.docx?rlkey=25bsdy4xe089sxacjeux9txts&dl=0"
   >Условиями акции</DocumentLink>.
  </small>:<>
   <button data-ui-action="secondary" type="button" disabled={busy||remaining>0} onClick={()=>void task(requestCode)}>{remaining>0?`Новый код через ${remaining} сек.`:'Отправить новый код'}</button>
   <button data-ui-action="secondary" type="button" disabled={busy} onClick={changeEmail}>Изменить почту</button>
  </>}
 </form>;
 const complete=profile.tickets.length>0,earned=profile.tickets.some(t=>t.kind==='activity'),eligible=hasCompletedBothGames(profile.gameProgress);
 return <div className="participant-account">{!complete||edit?<form className="form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void task(async()=>{const p=await api('profile',{first:f.get('first'),last:f.get('last'),agglomeration:f.get('agglomeration'),consent:true});onChange(p);setEdit(false);setArrival(true)})}}><p className="verified-mail">✓ {profile.email} · почта подтверждена</p><div className="profile-names"><label>Укажите своё имя<input name="first" required minLength={2} maxLength={100} defaultValue={profile.first} autoComplete="given-name"/></label><label>Укажите свою фамилию<input name="last" required minLength={2} maxLength={100} defaultValue={profile.last} autoComplete="family-name"/></label></div><label>Название агломерации<select name="agglomeration" required defaultValue={AGGLOMERATIONS.find(name=>name===profile.agglomeration)??''}><option value="" disabled>Выберите агломерацию</option>{AGGLOMERATIONS.map(a=><option key={a}>{a}</option>)}</select></label><label className="check-line"><input type="checkbox" required/>Согласен на обработку этих данных для участия в корпоративном спецпроекте.</label><button data-ui-action="accent" className="button primary" disabled={busy}>{busy?'Сохраняем…':complete?'Сохранить профиль':'Получить первый билет'}</button></form>:<><div className="account-intro"><div><h3>{profile.first} {profile.last}</h3><p>{profile.agglomeration}</p></div><button data-ui-action="secondary" className="text-link" onClick={()=>setEdit(true)}>Изменить</button></div><div className="account-tickets">{profile.tickets.map(t=><div key={t.id}><Ticket3D name={profile.name} number={t.number} earned={t.kind==='activity'} celebrate={arrival}/><a className="button dark" href={'/api/participant?ticket='+t.id}>Скачать билет</a><button data-ui-action="secondary" className="text-link" disabled={busy} onClick={()=>void task(async()=>{const r=await api('emailTicket',{id:t.id});setMessage(r.delivery==='undelivered'?'Не доставлено. Билет уже участвует в розыгрыше. Проверьте адрес с поддержкой.':r.delivery==='sent'?'Билет отправлен на '+profile.email:'Билет в очереди на отправку. Он уже участвует в розыгрыше.')})}>Отправить на мою почту</button></div>)}</div><p>Ваш билет уже участвует. Вам остаётся только смотреть эфир.</p><div className="double-luck"><span>ДВОЙНАЯ УДАЧА</span><h3>{earned?'Второй билет — ваш!':'Заработайте второй билет'}</h3>{!earned&&<p>Пройдите все задания обеих игр — «Поле чудес» и «Угадай мелодию». Второй билет появится в кабинете автоматически.</p>}<div className="reward-meters">{(['yak','pelsh'] as const).map(id=><label key={id}>{id==='yak'?'Поле чудес':'Угадай мелодию'} · {profile.gameProgress[id].solved} из {profile.gameProgress[id].total}<progress max={profile.gameProgress[id].total||1} value={profile.gameProgress[id].solved}/></label>)}</div>{earned?<p>Оба номера участвуют. Играйте дальше для удовольствия — новых билетов больше не будет.</p>:<button data-ui-action="accent" className="button primary" disabled={busy} onClick={()=>eligible?void task(async()=>{onChange(await api('reward'));setArrival(true)}):onWalk()}>{eligible?'Проверить билет':'Перейти к играм →'}</button>}</div></>}
 {error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status" className="form-success">{message}</p>}<button data-ui-action="secondary" className="text-link" disabled={busy} onClick={()=>void task(async()=>{await api('logout');onChange(null)})}>Выйти из кабинета</button></div>
}
