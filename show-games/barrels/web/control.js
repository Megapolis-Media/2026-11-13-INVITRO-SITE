import { message, sendCommand } from '/broadcast.js';

const panel = document.querySelector('#barrels');
const buttons = [...panel.querySelectorAll('button[data-number]')];
const count = panel.querySelector('.barrel-count');
const clear = panel.querySelector('.barrel-clear');
const error = panel.querySelector('.barrel-error');
let state;
const pending = new Set();
let commands = Promise.resolve();
let clearing = false;

function render() {
  const drawn = state?.numbers ?? [];
  count.value = `${drawn.length} из 4`;
  clear.disabled = !state || !drawn.length || clearing || pending.size > 0;
  for (const button of buttons) {
    const number = Number(button.dataset.number);
    const played = drawn.includes(number);
    button.toggleAttribute('data-drawn', played);
    button.disabled = !state || played || clearing || pending.has(number);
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

panel.addEventListener('game-state', ({ detail }) => {
  state = detail;
  render();
});
