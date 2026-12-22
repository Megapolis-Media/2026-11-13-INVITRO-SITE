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
const layoutDraft = new Map();
let commands = Promise.resolve();
let pendingRolls = 0;
let requestedRolls = 0;
let clearing = false;

function render() {
  const drawn = state?.numbers ?? [];
  const full = state && Math.max(drawn.length, requestedRolls) >= state.roundLimit;
  count.value = state ? `${drawn.length} из ${state.roundLimit}` : count.defaultValue;
  clear.disabled = !state || !drawn.length || clearing || pendingRolls > 0;
  for (const button of buttons) {
    const number = Number(button.dataset.number);
    button.toggleAttribute('data-drawn', drawn.includes(number));
    button.disabled = !state || full || clearing;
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
    try {
      await sendCommand('barrels', command);
      return true;
    } catch (failure) {
      message(error, failure.message);
      return false;
    }
  });
  return commands;
}

for (const button of buttons) {
  button.addEventListener('click', async () => {
    const number = Number(button.dataset.number);
    const { generation, numbers } = state;
    // Reserve a slot while the command and its state update travel separately.
    requestedRolls = Math.max(numbers.length, requestedRolls) + 1;
    pendingRolls += 1;
    render();
    const accepted = await submit({ action: 'roll', number });
    pendingRolls -= 1;
    if (!accepted && state?.generation === generation) {
      requestedRolls = Math.max(state.numbers.length, requestedRolls - 1);
    }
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
  if (detail?.generation !== state?.generation) requestedRolls = 0;
  state = detail;
  render();
});
