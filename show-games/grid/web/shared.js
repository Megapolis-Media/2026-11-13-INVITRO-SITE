export const numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export function connect(view, render, offline) {
  const stream = new EventSource(`/grid/events?view=${view}`);
  stream.addEventListener('message', event => render(JSON.parse(event.data)));
  stream.addEventListener('error', offline);
}

export function showMessage(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

export function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
