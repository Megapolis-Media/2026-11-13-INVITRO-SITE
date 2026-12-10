'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { MessagePage, RecoveryDetails, SupportMessage, SupportTicket, TicketPage } from '@/lib/support/contract';
import { recoveryCodePattern, supportTopics } from '@/lib/support/fields';
import './support-chat.css';

const statuses = { NEW: 'Ожидает ответа', IN_PROGRESS: 'В работе', CLOSED: 'Закрыто' };
const timeFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
const expiryFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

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

type Contact = { name: string; email: string };
type Draft = Contact & { subject: string; body: string };
const emptyContact: Contact = { name: '', email: '' };
type InboxPage = TicketPage & { kind: 'guest' | 'account'; contact?: Contact };
type OpenTicket = { ticket: SupportTicket; guest: boolean; showRecovery?: boolean };

function SupportForm({ newTicket, contact, send }: {
  newTicket?: boolean;
  contact?: Contact;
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
    const field = (name: keyof Draft) => String(fields.get(name) ?? '').trim();
    const draft = { subject: field('subject'), body: field('body'), name: field('name'), email: field('email') };
    if (!draft.body || (newTicket && !draft.subject)) {
      setError(newTicket ? 'Выберите тему и введите сообщение.' : 'Введите сообщение.');
      return;
    }
    if (!last.current || (Object.keys(draft) as (keyof Draft)[]).some(key => last.current?.draft[key] !== draft[key])) {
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

  return <form className={`form support-chat-form${newTicket ? '' : ' support-chat-composer'}`} onSubmit={submit}>
    {contact && <div className="support-chat-contact">
      <label>Ваше имя<input name="name" autoComplete="name" defaultValue={contact.name} maxLength={120} required disabled={busy} /></label>
      <label>Электронная почта<input type="email" name="email" autoComplete="email" defaultValue={contact.email} maxLength={254} required disabled={busy} /></label>
    </div>}
    {newTicket && <label>Тема<select name="subject" defaultValue="" required disabled={busy}>
      <option value="" disabled>Выберите тему</option>
      {supportTopics.map(topic => <option key={topic}>{topic}</option>)}
    </select></label>}
    <label><span className={newTicket ? undefined : 'sr-only'}>Сообщение</span>
      <textarea name="body" rows={newTicket ? 3 : 1} placeholder={newTicket ? undefined : 'Сообщение…'} maxLength={4000} required disabled={busy} />
    </label>
    {error && <p role="alert" className="support-chat-error">{error}</p>}
    <button type="submit" data-ui-action="solid" className="ny-button" disabled={busy} aria-busy={busy}>
      {busy ? 'Отправляем…' : newTicket ? 'Начать чат' : 'Отправить'}
    </button>
  </form>;
}

function NewTicketForm({ contact, showRecovery, choose }: { contact?: Contact; showRecovery?: boolean; choose: (value: OpenTicket) => void }) {
  return <SupportForm newTicket contact={contact} send={async ({ name, email, subject, body }, clientRequestId, signal) => {
    if (contact) await support('/session', signal, { name, email });
    const { ticket } = await support<{ ticket: SupportTicket }>('/tickets', signal, { subject, body, clientRequestId });
    if (!signal.aborted) choose({ ticket, guest: Boolean(contact), showRecovery });
  }} />;
}

function GuestRestore({ back, ready }: { back: () => void; ready: (page: InboxPage) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => { codeInput.current?.focus(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const recoveryCode = String(new FormData(event.currentTarget).get('code') ?? '').trim().toUpperCase();
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setError('');
    try {
      await support('/session/recover', request.signal, { recoveryCode });
      const page = await support<InboxPage>('/tickets', request.signal);
      if (!request.signal.aborted) ready(page);
    } catch (error) {
      if (!request.signal.aborted) setError(errorText(error));
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return <div className="support-chat">
    <form className="form support-chat-form" onSubmit={submit}>
      <label>Код восстановления<input ref={codeInput} name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false}
        minLength={4} maxLength={4} pattern={recoveryCodePattern} required disabled={busy} /></label>
      {error && <p role="alert" className="support-chat-error">{error}</p>}
      <button type="submit" data-ui-action="solid" className="ny-button" disabled={busy}>
        {busy ? 'Восстанавливаем…' : 'Восстановить переписку'}
      </button>
    </form>
    <button type="button" data-ui-action="secondary" disabled={busy} onClick={back}>К новому обращению</button>
  </div>;
}

function GuestRecoveryCode({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [details, setDetails] = useState<RecoveryDetails>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [copyStatus, setCopyStatus] = useState('');
  const codeInput = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (!open) {
      if (returnFocus.current) trigger.current?.focus();
      return;
    }
    const request = new AbortController();
    void support<RecoveryDetails>('/session/recovery-code', request.signal, {}).then(value => {
      if (!request.signal.aborted) setDetails(value);
    }).catch(error => {
      if (!request.signal.aborted) setError(errorText(error));
    });
    return () => request.abort();
  }, [open, attempt]);

  async function copy() {
    if (!details) return;
    try {
      await navigator.clipboard.writeText(details.recoveryCode);
      setCopyStatus('Код скопирован');
    } catch {
      codeInput.current?.focus();
      codeInput.current?.select();
      setCopyStatus('Скопируйте выделенный код.');
    }
  }

  return <div className="support-chat-recovery">
    {!open ? <button ref={trigger} type="button" data-ui-action="secondary" onClick={() => setOpen(true)}>
      Показать код восстановления
    </button> : <section className="support-chat-code" aria-label="Сохраните код">
      <div className="support-chat-code-heading">
        <strong>Сохраните код</strong>
        {details && <time dateTime={details.expiresAt}>До {expiryFormat.format(new Date(details.expiresAt))}</time>}
      </div>
      <div className="support-chat-code-actions">
        {details && <>
          <input ref={codeInput} aria-label="Код восстановления" value={details.recoveryCode} readOnly onFocus={event => event.currentTarget.select()} />
          <button type="button" data-ui-action="secondary" onClick={() => void copy()}>Скопировать</button>
        </>}
        {!details && !error && <p role="status">Загружаем код…</p>}
        {error && <button type="button" data-ui-action="secondary" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Повторить</button>}
        <button type="button" data-ui-action="secondary" onClick={() => {
          returnFocus.current = true;
          setOpen(false);
          setDetails(undefined);
          setCopyStatus('');
          setError('');
        }}>Готово</button>
      </div>
      {details && <p>На другом устройстве выберите «У меня есть код».</p>}
      {copyStatus && <p role="status">{copyStatus}</p>}
      {error && <p role="alert" className="support-chat-error">{error}</p>}
    </section>}
  </div>;
}

function GuestSetup({ restore, choose, onSignIn }: { restore: (page: InboxPage) => void; choose: (value: OpenTicket) => void; onSignIn: () => void }) {
  const [recovering, setRecovering] = useState(false);
  if (recovering) return <GuestRestore back={() => setRecovering(false)} ready={restore} />;
  return <div className="support-chat">
    <div className="support-chat-actions">
      <button type="button" data-ui-action="secondary" onClick={() => setRecovering(true)}>У меня есть код</button>
      <button type="button" data-ui-action="secondary" onClick={onSignIn}>Войти в аккаунт</button>
    </div>
    <NewTicketForm contact={emptyContact} showRecovery choose={choose} />
  </div>;
}

function TicketInbox({ choose, onNew, onSignIn }: { choose: (value: OpenTicket) => void; onNew: (page: InboxPage) => void; onSignIn: () => void }) {
  const [page, setPage] = useState<InboxPage>();
  const [before, setBefore] = useState<number>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [needsSession, setNeedsSession] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void support<InboxPage>(`/tickets${before ? `?before=${before}` : ''}`, controller.signal).then(result => {
      if (!controller.signal.aborted) setPage(previous => before && previous
        ? { ...previous, ...result, tickets: [...previous.tickets, ...result.tickets] } : result);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof SupportError && error.code === 'SUPPORT_SESSION_REQUIRED') setNeedsSession(true);
      else setError(errorText(error));
    });
    return () => controller.abort();
  }, [before, attempt]);

  if (needsSession) return <GuestSetup onSignIn={onSignIn} choose={choose} restore={page => {
    if (page.tickets[0]) { choose({ ticket: page.tickets[0], guest: true }); return; }
    setNeedsSession(false);
    setBefore(undefined);
    setPage(page);
  }} />;

  if (page && !page.tickets.length && !error) return <div className="support-chat">
    <NewTicketForm contact={page.kind === 'guest' ? page.contact ?? emptyContact : undefined}
      showRecovery={page.kind === 'guest'} choose={choose} />
  </div>;

  return <div className="support-chat">
    {page && <button type="button" className="ny-button" data-ui-action="solid" onClick={() => onNew(page)}>Новое обращение</button>}
    {!page && !error && <p role="status">Загружаем обращения…</p>}
    {!!page?.tickets.length && <ul className="support-chat-tickets" aria-label="Ваши обращения">
      {page.tickets.map(ticket => <li key={ticket.id}><button type="button" data-ui-action="secondary" onClick={() => choose({ ticket, guest: page.kind === 'guest' })}>
        <strong>{ticket.subject}</strong><span>{ticket.ticketId} · {statuses[ticket.status]}</span>
      </button></li>)}
    </ul>}
    {page?.hasMore && page.nextCursor && !error && <button type="button" data-ui-action="secondary"
      disabled={before === page.nextCursor} onClick={() => setBefore(page.nextCursor ?? undefined)}>
      {before === page.nextCursor ? 'Загружаем…' : 'Показать ещё'}
    </button>}
    {error && <><p role="alert" className="support-chat-error">{error}</p><button type="button" data-ui-action="secondary"
      onClick={() => { setError(''); setAttempt(value => value + 1); }}>Повторить</button></>}
    {page?.kind === 'guest' && page.tickets.length > 0 && <GuestRecoveryCode />}
  </div>;
}

function Conversation({ ticket, guest, showRecovery, back }: OpenTicket & { back: () => void }) {
  const [status, setStatus] = useState(ticket.status);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const path = `/tickets/${ticket.id}/messages`;
  const cursor = useRef(0);
  const refresh = useRef<() => void>(() => {});
  const list = useRef<HTMLDivElement>(null);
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

  return <div className="support-chat support-chat-conversation">
    <header className="support-chat-heading">
      <div><h3>{ticket.subject}</h3><span aria-live="polite">{statuses[status]}</span><span className="support-chat-ticket-id">{ticket.ticketId}</span></div>
      <button type="button" data-ui-action="secondary" onClick={back}>К обращениям</button>
    </header>
    {guest && <GuestRecoveryCode initiallyOpen={showRecovery} />}
    <div ref={list} className="support-chat-history" tabIndex={0} role="region" aria-label="История переписки"
      onScroll={event => { const element = event.currentTarget; stickToEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < 60; }}>
      {!ready && !error && <p role="status">Загружаем переписку…</p>}
      <ol role="log" aria-label="Переписка" className="support-chat-messages">
        {messages.map(message => <li key={message.id} data-author={message.authorType === 'visitor' ? 'visitor' : message.authorType === 'system' ? 'system' : 'support'}>
          {message.authorType !== 'system' && <div><strong>{message.authorName}</strong><time dateTime={message.createdAt}>{timeFormat.format(new Date(message.createdAt))}</time></div>}
          <p>{message.body}</p>
        </li>)}
      </ol>
      {error && <div><p role="alert" className="support-chat-error">{error}</p><button type="button" data-ui-action="secondary" onClick={() => refresh.current()}>Повторить</button></div>}
    </div>
    {status === 'CLOSED' ? <p>Это обращение закрыто.</p> : ready && <SupportForm send={async ({ body }, clientMessageId, signal) => {
      await support(path, signal, { body, clientMessageId });
      if (!signal.aborted) refresh.current();
    }} />}
  </div>;
}

export default function SupportChat({ onSignIn }: { onSignIn: () => void }) {
  const [view, setView] = useState<'inbox' | { page: InboxPage } | OpenTicket>('inbox');
  const back = () => setView('inbox');
  if (view === 'inbox') return <TicketInbox choose={setView} onNew={page => setView({ page })} onSignIn={onSignIn} />;
  if ('page' in view) return <div className="support-chat">
    <button type="button" data-ui-action="secondary" onClick={back}>К обращениям</button>
    <NewTicketForm contact={view.page.kind === 'guest' ? view.page.contact ?? emptyContact : undefined}
      showRecovery={view.page.kind === 'guest' && view.page.tickets.length === 0} choose={setView} />
  </div>;
  return <Conversation key={view.ticket.id} {...view} back={back} />;
}
