import { isCounterId, maxSnippetSize } from './config';

const init = /\bym\s*\(\s*([^,()\n]+?)\s*,\s*(['"])init\2\s*/g;
const yandexUrl = /(?:https?:)?\/\/mc\.yandex\.(?:ru|com)\/(?:metrika\/tag\.js(?:\?[^\s"'<>),]*)?|watch\/[^\s"'<>),]+)/gi;
const broken = () => new Error('Не удалось прочитать код Метрики. Загрузите стандартный TXT-файл из Яндекса.');

function webvisorOption(input: string): boolean | undefined {
  if (input.startsWith(')')) return;
  const start = /^,\s*\{/.exec(input);
  if (!start) throw broken();
  const parts: string[] = [];
  const stack = ['}'];
  let quote = '';
  let from = start[0].length;
  for (let i = from; i < input.length; i++) {
    const char = input[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'" || char === '`') quote = char;
    else if (char === '{' || char === '[' || char === '(') stack.push({ '{': '}', '[': ']', '(': ')' }[char]);
    else if (char === '}' || char === ']' || char === ')') {
      if (stack.pop() !== char) throw broken();
      if (stack.length === 0) {
        if (!/^\s*\)/.test(input.slice(i + 1))) throw broken();
        parts.push(input.slice(from, i));
        const values = parts.flatMap((part, index) => {
          if (!part.trim() && index === parts.length - 1) return [];
          const field = /^\s*([\w$]+|"[\w$]+"|'[\w$]+')\s*:\s*([\s\S]+?)\s*$/.exec(part);
          if (!field || !field[2].trim()) throw broken();
          if (field[1].replace(/^['"]|['"]$/g, '') !== 'webvisor') return [];
          if (field[2] !== 'true' && field[2] !== 'false') throw broken();
          return [field[2] === 'true'];
        });
        if (new Set(values).size > 1) throw broken();
        return values[0];
      }
    } else if (char === ',' && stack.length === 1) {
      parts.push(input.slice(from, i));
      from = i + 1;
    }
  }
  throw broken();
}

export function parseMetrikaSnippet(input: string): { counterId: string; webvisor?: boolean } {
  if (!input.trim()) throw new Error('Файл пуст. Выберите TXT-файл с кодом счётчика.');
  if (input.length > maxSnippetSize || input.includes('\0')) throw broken();
  const ids = new Set<string>();
  const options = new Set<boolean>();
  const include = (id: string) => {
    if (!isCounterId(id)) throw broken();
    ids.add(id);
  };
  for (const match of input.matchAll(init)) {
    include(match[1]);
    const value = webvisorOption(input.slice(match.index + match[0].length));
    if (value !== undefined) options.add(value);
  }
  const urls: string[] = input.match(yandexUrl) ?? [];
  if (/^\/(?:metrika\/tag\.js\?|watch\/)\S+$/.test(input.trim())) urls.push(input.trim());
  for (const value of urls) {
    const url = new URL(value.replaceAll('&amp;', '&'), 'https://mc.yandex.ru');
    if (url.pathname.startsWith('/watch/')) include(url.pathname.slice('/watch/'.length));
    else for (const id of url.searchParams.getAll('id')) include(id);
  }
  if (ids.size === 0) throw broken();
  if (ids.size > 1) throw new Error('В файле найдены разные номера счётчиков. Оставьте код одного счётчика.');
  if (options.size > 1) throw new Error('В файле указаны разные значения Вебвизора.');
  return { counterId: [...ids][0], webvisor: [...options][0] };
}
