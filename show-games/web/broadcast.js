export function element(tag, className = '', text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function message(node, text) {
  node.textContent = text;
  node.hidden = !text;
}

export function subscribe(url, render, offline = () => {}) {
  const stream = new EventSource(url);
  stream.addEventListener('message', event => render(JSON.parse(event.data)));
  stream.addEventListener('error', offline);
}

export function displayFeed(id, render, offline) {
  if (window.parent !== window && new URLSearchParams(location.search).has('preview')) {
    window.addEventListener('message', event => {
      if (event.source === window.parent && event.origin === location.origin && event.data?.game === id) render(event.data.state);
    });
  } else subscribe(`/${id}/events`, render, offline);
}

export function setDisplayVisibility(placement, visible) {
  placement.dataset.visible = String(visible);
  placement.setAttribute('aria-hidden', String(!visible));
}

export async function sendCommand(id, command) {
  const response = await fetch(`/${id}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command),
  });
  if (!response.ok) throw new Error((await response.json()).error);
}
