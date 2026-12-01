'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { MessagePage, SupportMessage, SupportTicket, TicketPage } from '@/lib/support/contract';
import './support-chat.css';

const statuses = { NEW: 'Новое', IN_PROGRESS: 'В работе', CLOSED: 'Закрыто' };
const timeFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' });

class SupportError extends Error {
  constructor(message: string, readonly code: string) { super(message); }
}

async function support<T>(path: string, signal: AbortSignal, payload?: object): Promise<T> {
  const response = await fetch('/support-api' + path, {
    cache: 'no-store', signal,
    ...(payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error : '';
    const code = data && typeof data === 'object' && 'code' in data && typeof data.code === 'string' ? data.code : '';
    throw new SupportError(detail || 'Чат поддержки временно недоступен.', code);
  }
  if (!data || typeof data !== 'object') throw new Error('Поддержка вернула неполный ответ.');
  return data as T;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Чат поддержки временно недоступен.';
}

type Draft = { subject: string; body: string };

function SupportForm({ newTicket, send }: {
  newTicket?: boolean;
  send: (draft: Draft, requestId: string, signal: AbortSignal) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const last = useRef<{ draft: Draft; id: string } | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const draft = { subject: String(fields.get('subject') ?? '').trim(), body: String(fields.get('message') ?? '').trim() };
    if (!draft.body || (newTicket && !draft.subject)) {
      setError(newTicket ? 'Введите тему и опишите проблему.' : 'Введите сообщение.');
      return;
    }
    if (last.current?.draft.subject !== draft.subject || last.current.draft.body !== draft.body) {
      last.current = { draft, id: crypto.randomUUID() };
    }
    const current = new AbortController();
    pending.current = current;
    setBusy(true);
    setError('');
    try {
      await send(draft, last.current.id, current.signal);
      if (!current.signal.aborted) { form.reset(); last.current = null; }
    } catch (error) {
      if (!current.signal.aborted) setError(errorText(error));
    } finally {
      pending.current = null;
      if (!current.signal.aborted) setBusy(false);
    }
  }

  return <form className="form support-chat-form" onSubmit={submit}>
    {newTicket && <label>Тема<input name="subject" maxLength={160} required disabled={busy} /></label>}
    <label>{newTicket ? 'Что случилось?' : 'Сообщение'}<textarea name="message" maxLength={4000} required disabled={busy} /></label>
    {error && <p role="alert" className="support-chat-error">{error}</p>}
    <button type="submit" data-ui-action="solid" className="ny-button" disabled={busy}>{busy ? 'Отправляем…' : 'Отправить'}</button>
  </form>;
}

function GuestSetup({ ready, onSignIn }: { ready: () => void; onSignIn: () => void }) {
  const [recover, setRecover] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const field = recover ? 'recoveryCode' : 'name';
    const value = String(new FormData(event.currentTarget).get(field) ?? '').trim();
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setError('');
    try {
      await support(recover ? '/session/recover' : '/session', request.signal, { [field]: value });
      if (!request.signal.aborted) ready();
    } catch (error) {
      if (!request.signal.aborted) setError(errorText(error));
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return <div className="support-chat">
    <form className="form" key={String(recover)} onSubmit={submit}>
      {recover
        ? <label>Код восстановления<input name="recoveryCode" type="password" autoComplete="off" minLength={20} maxLength={512} required disabled={busy}/></label>
        : <label>Как к вам обращаться?<input name="name" autoComplete="name" maxLength={120} required disabled={busy}/></label>}
      {error && <p role="alert" className="support-chat-error">{error}</p>}
      <button type="submit" data-ui-action="solid" className="ny-button" disabled={busy}>
        {busy ? 'Подключаем…' : recover ? 'Восстановить переписку' : 'Начать гостевой чат'}
      </button>
    </form>
    <div className="support-chat-actions">
      <button type="button" data-ui-action="secondary" disabled={busy} onClick={() => { setError(''); setRecover(value => !value); }}>
        {recover ? 'Начать новый чат' : 'Есть код восстановления'}
      </button>
      <button type="button" data-ui-action="secondary" disabled={busy} onClick={onSignIn}>Войти в аккаунт</button>
    </div>
  </div>;
}

function GuestRecoveryCode() {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function reveal() {
    if (code) { setCode(''); return; }
    if (pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setError('');
    try {
      const { recoveryCode } = await support<{ recoveryCode: string }>('/session/recovery-code', request.signal, {});
      if (!request.signal.aborted) setCode(recoveryCode);
    } catch (error) {
      if (!request.signal.aborted) setError(errorText(error));
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return <div className="support-chat form">
    <button type="button" data-ui-action="secondary" disabled={busy} onClick={reveal}>
      {busy ? 'Загружаем код…' : code ? 'Скрыть код восстановления' : 'Показать код восстановления'}
    </button>
    {code && <><label>Код восстановления<input value={code} readOnly onFocus={event => event.currentTarget.select()}/></label>
      <p>Сохраните его, чтобы открыть гостевые обращения в другом браузере. Никому не передавайте этот код.</p></>}
    {error && <p role="alert" className="support-chat-error">{error}</p>}
  </div>;
}

type InboxPage = TicketPage & { kind: 'guest' | 'account' };

function TicketInbox({ choose, onNew, onSignIn }: { choose: (ticket: SupportTicket) => void; onNew: () => void; onSignIn: () => void }) {
  const [page, setPage] = useState<InboxPage>();
  const [before, setBefore] = useState<number>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [needsSession, setNeedsSession] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void support<InboxPage>(`/tickets${before ? `?before=${before}` : ''}`, controller.signal).then(result => {
      if (!controller.signal.aborted) setPage(previous => before && previous
        ? { ...result, tickets: [...previous.tickets, ...result.tickets] } : result);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof SupportError && error.code === 'SUPPORT_SESSION_REQUIRED') setNeedsSession(true);
      else setError(errorText(error));
    });
    return () => controller.abort();
  }, [before, attempt]);

  if (needsSession) return <GuestSetup onSignIn={onSignIn} ready={() => {
    setNeedsSession(false);
    setBefore(undefined);
    setPage(undefined);
    setAttempt(value => value + 1);
  }} />;

  return <div className="support-chat">
    {page && <button type="button" className="ny-button" data-ui-action="solid" onClick={onNew}>Новое обращение</button>}
    {!page && !error && <p role="status">Загружаем обращения…</p>}
    {page?.tickets.length === 0 && <p>Пока нет обращений.</p>}
    {!!page?.tickets.length && <ul className="support-chat-tickets" aria-label="Ваши обращения">
      {page.tickets.map(ticket => <li key={ticket.id}><button type="button" data-ui-action="secondary" onClick={() => choose(ticket)}>
        <strong>{ticket.subject}</strong><span>{ticket.ticketId} · {statuses[ticket.status]}</span>
      </button></li>)}
    </ul>}
    {page?.hasMore && page.nextCursor && !error && <button type="button" data-ui-action="secondary"
      disabled={before === page.nextCursor} onClick={() => setBefore(page.nextCursor ?? undefined)}>
      {before === page.nextCursor ? 'Загружаем…' : 'Показать ещё'}
    </button>}
    {error && <><p role="alert" className="support-chat-error">{error}</p><button type="button" data-ui-action="secondary"
      onClick={() => { setError(''); setAttempt(value => value + 1); }}>Повторить</button></>}
    {page?.kind === 'guest' && <GuestRecoveryCode />}
  </div>;
}

function Conversation({ ticket, back }: { ticket: SupportTicket; back: () => void }) {
  const [status, setStatus] = useState(ticket.status);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const path = `/tickets/${ticket.id}/messages`;
  const cursor = useRef(0);
  const refresh = useRef<() => void>(() => {});
  const list = useRef<HTMLOListElement>(null);
  const stickToEnd = useRef(true);

  useEffect(() => {
    const element = list.current;
    if (element && stickToEnd.current) element.scrollTop = element.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    let active: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 5000;
    let closed = false;

    function pause() {
      clearTimeout(timer);
      active?.abort();
      active = undefined;
    }

    async function poll() {
      if (active || document.hidden) return;
      clearTimeout(timer);
      const current = new AbortController();
      active = current;
      try {
        let more = true;
        while (more && !current.signal.aborted) {
          const result = await support<MessagePage>(`${path}?after=${cursor.current}`, current.signal);
          if (current.signal.aborted) return;
          if (result.hasMore && result.nextCursor <= cursor.current) throw new Error('Не удалось продолжить загрузку переписки.');
          cursor.current = Math.max(cursor.current, result.nextCursor);
          if (result.messages.length) setMessages(previous => [...previous, ...result.messages]);
          setStatus(result.ticket.status);
          closed = result.ticket.status === 'CLOSED';
          more = result.hasMore;
        }
        setReady(true);
        setError('');
        delay = 5000;
      } catch (error) {
        if (!current.signal.aborted) {
          setError(errorText(error));
          delay = Math.min(delay * 2, 60_000);
        }
      } finally {
        if (active === current) {
          active = undefined;
          if (!closed && !document.hidden) timer = setTimeout(poll, delay);
        }
      }
    }

    function onVisibilityChange() {
      if (document.hidden) pause();
      else if (!closed) void poll();
    }
    refresh.current = () => { void poll(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    void poll();
    return () => {
      pause();
      refresh.current = () => {};
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [path]);

  return <div className="support-chat">
    <button type="button" data-ui-action="secondary" onClick={back}>К обращениям</button>
    <div><h3>{ticket.subject}</h3><span>{ticket.ticketId} · {statuses[status]}</span></div>
    {!ready && !error && <p role="status">Загружаем переписку…</p>}
    {!!messages.length && <ol ref={list} role="log" aria-label="Переписка" className="support-chat-messages" tabIndex={0}
      onScroll={event => { const element = event.currentTarget; stickToEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < 60; }}>
      {messages.map(message => <li key={message.id} data-author={message.authorType === 'visitor' ? 'visitor' : 'support'}>
        <div><strong>{message.authorName}</strong><time dateTime={message.createdAt}>{timeFormat.format(new Date(message.createdAt))}</time></div>
        <p>{message.body}</p>
      </li>)}
    </ol>}
    {error && <div><p role="alert" className="support-chat-error">{error}</p><button type="button" data-ui-action="secondary" onClick={() => refresh.current()}>Повторить</button></div>}
    {status === 'CLOSED' ? <p>Это обращение закрыто.</p> : ready && <SupportForm send={async ({ body }, clientMessageId, signal) => {
      await support(path, signal, { body, clientMessageId });
      if (!signal.aborted) refresh.current();
    }} />}
  </div>;
}

export default function SupportChat({ onSignIn }: { onSignIn: () => void }) {
  const [view, setView] = useState<'inbox' | 'new' | SupportTicket>('inbox');
  const back = () => setView('inbox');
  if (view === 'inbox') return <TicketInbox choose={setView} onNew={() => setView('new')} onSignIn={onSignIn} />;
  if (view === 'new') return <div className="support-chat">
    <button type="button" data-ui-action="secondary" onClick={back}>К обращениям</button>
    <SupportForm newTicket send={async ({ subject, body }, clientRequestId, signal) => {
      const result = await support<{ ticket: SupportTicket }>('/tickets', signal, { subject, body, clientRequestId });
      if (!signal.aborted) setView(result.ticket);
    }} />
  </div>;
  return <Conversation key={view.id} ticket={view} back={back} />;
}
