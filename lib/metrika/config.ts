export const metrikaTagUrl = 'https://mc.yandex.ru/metrika/tag.js';
export const maxSnippetSize = 64 * 1024;

export type MetrikaSettings = { counterId: string; enabled: boolean; webvisor: boolean };
export const emptyMetrika: MetrikaSettings = { counterId: '', enabled: false, webvisor: false };

export function isCounterId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value);
}

export function metrikaSettings(value: unknown): MetrikaSettings {
  const { counterId, enabled, webvisor } = (value ?? {}) as Partial<MetrikaSettings>;
  if (typeof enabled !== 'boolean' || typeof webvisor !== 'boolean') {
    throw new Error('Проверьте переключатели счётчика и Вебвизора.');
  }
  if (!(isCounterId(counterId) || (counterId === '' && !enabled))) {
    throw new Error('Введите номер счётчика из цифр без пробелов и начального нуля.');
  }
  return { counterId, enabled, webvisor };
}

export function metrikaPage(url: URL, embedded: boolean) {
  return url.origin === 'https://invitrotv.ru' && url.pathname === '/'
    && !embedded && !url.searchParams.has('preview');
}

export function counterLink(id: string) {
  return `https://metrika.yandex.ru/dashboard?id=${id}`;
}
