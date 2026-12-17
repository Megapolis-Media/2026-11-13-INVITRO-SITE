import { message, sendCommand, subscribe } from './broadcast.js';
import { createGameSound } from './game-sound.js';

const cards = [...document.querySelectorAll('[data-game]')].map(card => ({
  id: card.dataset.game, card, frame: card.querySelector('iframe'),
  status: card.querySelector('.game-status'), button: card.querySelector('.game-visibility'),
  state: null,
}));
const error = document.querySelector('.graphics-error');
const soundButton = document.querySelector('#game-sound');
const sound = createGameSound(cards.map(({ id }) => id));
soundButton?.addEventListener('click', () => {
  const enabled = soundButton.getAttribute('aria-pressed') !== 'true';
  sound.setEnabled(enabled);
  soundButton.setAttribute('aria-pressed', String(enabled));
  soundButton.textContent = enabled ? 'Звук включён' : 'Включить звук';
});

for (const view of cards) {
  const preview = view.frame.parentElement;
  new ResizeObserver(() => {
    view.frame.style.transform = `scale(${preview.clientWidth / 1280})`;
  }).observe(preview);

  function previewState() {
    if (view.state) view.frame.contentWindow.postMessage({ game: view.id, state: view.state }, location.origin);
  }
  view.frame.addEventListener('load', previewState);
  view.update = state => {
    view.state = state;
    void sound.update(view.id, state);
    view.status.textContent = state ? state.visible ? 'В эфире' : 'Скрыт' : 'Нет связи';
    view.status.dataset.live = String(Boolean(state?.visible));
    view.button.textContent = state?.visible ? 'Скрыть' : 'Показать';
    view.button.disabled = !state?.canShow;
    previewState();
  };
  view.button.addEventListener('click', async () => {
    view.button.disabled = true;
    message(error, '');
    try { await sendCommand(view.id, { action: 'visibility', visible: !view.state.visible }); }
    catch (failure) { message(error, failure.message); view.button.disabled = !view.state?.canShow; }
  });
}

if (cards.length) {
  subscribe('/graphics/events', states => {
    for (const view of cards) view.update(states[view.id]);
  }, () => {
    for (const view of cards) view.update(null);
  });
}
