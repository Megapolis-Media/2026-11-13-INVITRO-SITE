import { isCounterId, metrikaTagUrl } from './config';

type Command = (id: number, action: 'init', options: { webvisor: boolean }) => void;
type MetrikaWindow = Window & { ym?: Command; invitroMetrikaStarted?: boolean };

export function startMetrika(window: MetrikaWindow, counterId: string, webvisor: boolean) {
  if (!isCounterId(counterId) || window.invitroMetrikaStarted) return;
  const doc = window.document;
  if ([...doc.scripts].some(script => script.src.split('?')[0] === metrikaTagUrl)) return;
  window.invitroMetrikaStarted = true;
  const queue: Parameters<Command>[] = [];
  window.ym ??= Object.assign((...args: Parameters<Command>) => queue.push(args), { a: queue, l: Date.now() });
  window.ym(Number(counterId), 'init', { webvisor });
  const script = doc.createElement('script');
  script.src = metrikaTagUrl;
  script.async = true;
  doc.head.appendChild(script);
}

export function probeMetrika(counterId: string, signal: AbortSignal): Promise<void> {
  if (!isCounterId(counterId)) return Promise.reject(new Error('Укажите номер счётчика.'));
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'Проверка Яндекс.Метрики';
    frame.sandbox.add('allow-scripts');
    const finish = (error?: Error) => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      signal.removeEventListener('abort', abort);
      frame.remove();
      if (error) reject(error);
      else resolve();
    };
    let loaded = false;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== 'null') return;
      if (event.data === 'metrika:ready') finish();
      if (event.data === 'metrika:loaded') loaded = true;
      if (event.data === 'metrika:blocked') finish(new Error('Браузер не смог загрузить официальный скрипт Яндекса. Проверьте сеть и блокировщик.'));
    };
    const abort = () => finish(new DOMException('Проверка отменена.', 'AbortError'));
    const timer = window.setTimeout(() => finish(new Error(loaded
      ? 'Скрипт загружен, но Яндекс не подтвердил готовность счётчика в изолированной проверке.'
      : 'Скрипт Яндекса не загрузился за отведённое время.')), 12_000);

    // У теста отдельный документ без доступа к странице админки. CSP запрещает запросы сбора статистики.
    frame.srcdoc = `<!doctype html><meta charset="utf-8">
      <meta name="referrer" content="no-referrer">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' ${metrikaTagUrl}; base-uri 'none'; form-action 'none'">
      <script>
        document.addEventListener('yacounter${counterId}inited', () => parent.postMessage('metrika:ready', '*'));
        window.ym = function () {(window.ym.a = window.ym.a || []).push(arguments)};
        window.ym.l = Date.now();
        window.ym(${counterId}, 'init', {defer:true, triggerEvent:true, webvisor:false, clickmap:false, trackLinks:false, accurateTrackBounce:false, disableYtm:true});
        var tag = document.createElement('script');
        tag.src = ${JSON.stringify(metrikaTagUrl)};
        tag.onload = () => parent.postMessage('metrika:loaded', '*');
        tag.onerror = () => parent.postMessage('metrika:blocked', '*');
        document.head.append(tag);
      </script>`;
    window.addEventListener('message', onMessage);
    signal.addEventListener('abort', abort, { once: true });
    document.body.appendChild(frame);
  });
}
