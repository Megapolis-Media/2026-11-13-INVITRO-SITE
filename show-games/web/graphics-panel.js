import { message, sendCommand, subscribe } from './broadcast.js';

const cards = [...document.querySelectorAll('[data-game]')].map(card => ({
  id: card.dataset.game, card, frame: card.querySelector('iframe'),
  status: card.querySelector('.game-status'), button: card.querySelector('.game-visibility'),
  state: null,
}));
const error = document.querySelector('.graphics-error');

function displayAudioControl() {
  const slider = document.querySelector('#display-noise');
  const output = document.querySelector('#display-noise-level');
  const toggle = document.querySelector('#display-noise-toggle');
  const feedback = document.querySelector('#display-noise-error');
  let savedSettings;
  let draft = null;
  let pending = Promise.resolve();
  let changingMute = false;

  function showLevel(level) {
    slider.value = level ?? slider.min;
    const text = level === null ? '−∞ дБ' : `${level < 0 ? '−' : ''}${Math.abs(level)} дБ`;
    output.value = text;
    slider.setAttribute('aria-valuetext', level === null ? 'Минус бесконечность, без фонового сигнала' : text);
  }

  function showMute() {
    toggle.disabled = !savedSettings;
    toggle.setAttribute('aria-busy', String(changingMute));
    toggle.textContent = savedSettings?.backgroundMuted ? 'Включить фон' : 'Выключить фон';
  }

  slider.addEventListener('input', () => {
    draft = { level: slider.value === slider.min ? null : slider.valueAsNumber };
    showLevel(draft.level);
  });
  slider.addEventListener('change', () => {
    const selected = draft;
    pending = pending.then(async () => {
      if (!selected || draft !== selected) return;
      message(feedback, '');
      try {
        await sendCommand('display-settings', { action: 'level', level: selected.level });
      } catch (failure) {
        if (draft === selected) {
          if (savedSettings) showLevel(savedSettings.backgroundGainDb);
          message(feedback, failure.message);
        }
      } finally {
        if (draft === selected) draft = null;
      }
    });
  });

  toggle.addEventListener('click', async () => {
    if (!savedSettings || changingMute) return;
    const before = savedSettings;
    const muted = !before.backgroundMuted;
    changingMute = true;
    showMute();
    message(feedback, '');
    try {
      await sendCommand('display-settings', { action: 'mute', muted });
      if (savedSettings === before) savedSettings = { ...before, backgroundMuted: muted };
    } catch (failure) { message(feedback, failure.message); }
    finally { changingMute = false; showMute(); }
  });

  return settings => {
    savedSettings = settings;
    slider.disabled = !settings;
    if (!draft && settings) showLevel(settings.backgroundGainDb);
    showMute();
  };
}

for (const view of cards) {
  const preview = view.frame.parentElement;
  new ResizeObserver(() => {
    view.frame.style.transform = `scale(${preview.clientWidth / view.frame.clientWidth})`;
  }).observe(preview);

  function previewState() {
    if (view.state) view.frame.contentWindow.postMessage({ game: view.id, state: view.state }, location.origin);
  }
  view.frame.addEventListener('load', previewState);
  view.update = state => {
    view.state = state;
    view.status.textContent = state ? state.visible ? 'В эфире' : 'Скрыт' : 'Нет связи';
    view.status.dataset.live = String(Boolean(state?.visible));
    view.button.textContent = state?.visible ? 'Скрыть' : 'Показать';
    view.button.disabled = !state?.canShow;
    previewState();
    view.card.dispatchEvent(new CustomEvent('game-state', { detail: state }));
  };
  view.button.addEventListener('click', async () => {
    view.button.disabled = true;
    message(error, '');
    try { await sendCommand(view.id, { action: 'visibility', visible: !view.state.visible }); }
    catch (failure) { message(error, failure.message); view.button.disabled = !view.state?.canShow; }
  });
}

if (cards.length) {
  const updateAudio = displayAudioControl();
  subscribe('/graphics/events', states => {
    updateAudio(states.displaySettings);
    for (const view of cards) view.update(states[view.id]);
  }, () => {
    updateAudio(null);
    for (const view of cards) view.update(null);
  });
}
