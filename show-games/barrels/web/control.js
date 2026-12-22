import { message, sendCommand } from '/broadcast.js';

const panel = document.querySelector('#barrels');
const buttons = [...panel.querySelectorAll('button[data-number]')];
const count = panel.querySelector('.barrel-count');
const clear = panel.querySelector('.barrel-clear');
const error = panel.querySelector('.barrel-error');
const settings = panel.querySelector('.barrel-settings');
const choices = settings.querySelectorAll('input');
const fields = settings.querySelectorAll('fieldset');
let state;
const pending = new Set();
const layoutDraft = new Map();
let commands = Promise.resolve();
let clearing = false;

function render() {
  const drawn = state?.numbers ?? [];
  const full = state && new Set([...drawn, ...pending]).size >= state.roundLimit;
  count.value = state ? `${drawn.length} из ${state.roundLimit}` : count.defaultValue;
  clear.disabled = !state || !drawn.length || clearing || pending.size > 0;
  for (const button of buttons) {
    const number = Number(button.dataset.number);
    const played = drawn.includes(number);
    button.toggleAttribute('data-drawn', played);
    button.disabled = !state || full || played || clearing || pending.has(number);
  }
  for (const field of fields) field.disabled = !state;
  for (const choice of choices) {
    const value = layoutDraft.get(choice.name)?.value ?? state?.[choice.name];
    if (value !== undefined) choice.checked = value === choice.value;
  }
}

function submit(command) {
  commands = commands.then(async () => {
    message(error, '');
    try { await sendCommand('barrels', command); }
    catch (failure) { message(error, failure.message); }
  });
  return commands;
}

for (const button of buttons) {
  button.addEventListener('click', async () => {
    const number = Number(button.dataset.number);
    pending.add(number);
    render();
    await submit({ action: 'roll', number });
    pending.delete(number);
    render();
  });
}

clear.addEventListener('click', async () => {
  clearing = true;
  render();
  await submit({ action: 'clear' });
  clearing = false;
  render();
});

settings.addEventListener('change', async ({ target }) => {
  const { name, value } = target;
  const draft = { value };
  layoutDraft.set(name, draft);
  await submit({ action: 'layout', [name]: value });
  if (layoutDraft.get(name) === draft) layoutDraft.delete(name);
  render();
});

panel.addEventListener('game-state', ({ detail }) => {
  state = detail;
  render();
});
