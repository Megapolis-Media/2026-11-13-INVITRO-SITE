'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { counterLink, emptyMetrika, isCounterId, maxSnippetSize, metrikaSettings, type MetrikaSettings } from '@/lib/metrika/config';
import { probeMetrika } from '@/lib/metrika/browser';
import { parseMetrikaSnippet } from '@/lib/metrika/snippet';

export default function MetrikaSettingsPanel({ authorization }: { authorization: string }) {
  const [saved, setSaved] = useState<MetrikaSettings | null>(null);
  const [draft, setDraft] = useState(emptyMetrika);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const probe = useRef<AbortController | null>(null);
  const endpoint = '/api/admin/metrika';

  useEffect(() => {
    const request = new AbortController();
    setError('');
    fetch(endpoint, { headers: { Authorization: authorization }, signal: request.signal })
      .then(async response => {
        const data = await response.json() as { error?: string };
        if (!response.ok) throw new Error(data.error);
        const settings = metrikaSettings(data);
        if (!request.signal.aborted) { setSaved(settings); setDraft(settings); }
      })
      .catch(error => { if (!request.signal.aborted) setError(error.message || 'Не удалось загрузить настройки.'); });
    return () => { request.abort(); probe.current?.abort(); };
  }, [authorization]);

  function change(patch: Partial<MetrikaSettings>) {
    setDraft(current => ({ ...current, ...patch }));
    setStatus('');
    setError('');
  }

  async function importFile(file?: File) {
    if (!file) return;
    setBusy(true);
    setStatus('');
    setError('');
    try {
      if (file.size > maxSnippetSize) throw new Error('Выберите TXT-файл размером до 64 КБ.');
      const { counterId, webvisor } = parseMetrikaSnippet(await file.text());
      change(webvisor === undefined ? { counterId } : { counterId, webvisor });
      const found = webvisor === undefined ? 'Вебвизор в файле не указан.' : webvisor ? 'Вебвизор включён.' : 'Вебвизор выключен.';
      setStatus(`Найден счётчик №${counterId}. ${found} Проверьте настройки и сохраните их.`);
    } catch (error) {
      setError((error as Error).message || 'Не удалось прочитать файл.');
    } finally { setBusy(false); }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const settings = metrikaSettings(draft);
      const response = await fetch(endpoint, {
        method: 'POST', headers: { Authorization: authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error);
      const published = metrikaSettings(data);
      setSaved(published);
      setDraft(published);
      setStatus('Настройки сохранены. Изменения применятся при следующей загрузке сайта.');
    } catch (error) { setError((error as Error).message || 'Не удалось сохранить настройки.'); }
    finally { setBusy(false); }
  }

  async function check() {
    const check = new AbortController();
    probe.current = check;
    setBusy(true);
    setError('');
    setStatus(`Проверяется счётчик №${draft.counterId}…`);
    try {
      await probeMetrika(draft.counterId, check.signal);
      setStatus(`Счётчик №${draft.counterId} загрузился и подтвердил готовность. Проверка не отправляет визит. Поступление данных проверяется отдельно в кабинете Яндекса.`);
    } catch (error) {
      if (!check.signal.aborted) { setStatus(''); setError(`Счётчик №${draft.counterId}. ${(error as Error).message}`); }
    } finally { if (!check.signal.aborted) setBusy(false); }
  }

  const dirty = saved && (draft.counterId !== saved.counterId || draft.enabled !== saved.enabled || draft.webvisor !== saved.webvisor);
  return <section className="control-card">
    <h2>Счётчик сайта</h2>
    <p>{saved ? (saved.enabled ? `Подключён счётчик №${saved.counterId}.` : 'Счётчик на сайте выключен.') : error ? 'Настройки недоступны.' : 'Загружаем настройки…'}</p>
    <form onSubmit={save}>
      <label className="media-field"><span>Номер счётчика</span>
        <input value={draft.counterId} onChange={event => change({ counterId: event.target.value })}
          inputMode="numeric" pattern="[1-9][0-9]{0,14}" maxLength={15} autoComplete="off" disabled={!saved || busy}/>
      </label>
      <label className="block-toggle">Включить счётчик<input type="checkbox" role="switch" checked={draft.enabled}
        onChange={event => change({ enabled: event.target.checked })} disabled={!saved || busy}/></label>
      <label className="block-toggle">Вебвизор<input type="checkbox" role="switch" checked={draft.webvisor}
        onChange={event => change({ webvisor: event.target.checked })} disabled={!saved || busy}/></label>
      <label className="media-field"><span>Импорт кода из TXT</span>
        <input type="file" accept=".txt,text/plain" disabled={!saved || busy} onChange={event => {
          void importFile(event.target.files?.[0]);
          event.target.value = '';
        }}/>
      </label>
      <div className="export-row">
        <button data-ui-action="accent" type="submit" disabled={!dirty || busy}>Сохранить настройки</button>
        <button data-ui-action="secondary" type="button" disabled={!saved || busy || !isCounterId(draft.counterId)}
          onClick={() => void check()}>Проверить подключение</button>
        {isCounterId(draft.counterId) && <a data-ui-action="secondary" href={counterLink(draft.counterId)} target="_blank" rel="noopener noreferrer">Открыть кабинет Яндекс.Метрики</a>}
      </div>
    </form>
    {status && <div className="control-status" role="status">{status}</div>}
    {error && <div className="control-error" role="alert">{error}</div>}
  </section>;
}
