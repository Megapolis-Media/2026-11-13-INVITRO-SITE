'use client';
import {useState} from 'react';
import Link from 'next/link';
import {studioAuthorization} from '@/lib/event/studio-authorization';
import Inbox from './inbox';

export default function Studio(){
  const [authorization,setAuthorization]=useState('');
  return <main className="production-panel">
    <Link href="/">← Телецентр ИНВИТРО</Link>
    <header className="inbox-header">
      <h1>Заявки участников</h1>
      {authorization&&<button data-ui-action="secondary" onClick={()=>setAuthorization('')}>Выйти</button>}
    </header>
    {authorization?<Inbox authorization={authorization}/>:<>
      <p>Войдите в пульт команды, чтобы посмотреть приветы, заказы песен и открытки.</p>
      <form className="inbox-login" onSubmit={e=>{
        e.preventDefault();
        const form=new FormData(e.currentTarget);
        setAuthorization(studioAuthorization(String(form.get('username')),String(form.get('password'))));
      }}>
        <input name="username" aria-label="Логин" autoComplete="username" placeholder="Логин" maxLength={100}/>
        <input name="password" aria-label="Пароль или ключ команды" type="password" autoComplete="current-password" placeholder="Пароль или ключ команды" required maxLength={512}/>
        <button data-ui-action="solid">Открыть пульт</button>
      </form>
    </>}
  </main>;
}
