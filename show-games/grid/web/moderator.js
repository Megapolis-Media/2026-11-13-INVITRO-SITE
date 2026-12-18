import { connect, element, numbers, showMessage } from './shared.js';
import { createImageEditor } from './image-editor.js';
import { sendCommand } from '/broadcast.js';

const get = id => document.getElementById('grid-' + id);
const board = get('board');
const counter = get('counter');
const connection = get('connection');
const actionError = get('action-error');
const playMode = get('play-mode');
const editMode = get('edit-mode');
const editHint = get('edit-hint');
const reset = get('reset');
const resetDialog = get('reset-dialog');
const cardDialog = get('card-dialog');
const imageEditor = createImageEditor(get('image-editor'), document.querySelector('#grid .game-preview iframe'), render);
const text = get('text');
const slot = get('slot');
const editError = get('edit-error');
const save = get('save');
const cancelEdit = get('cancel-edit');
const sideSelect = get('side');
let cards = [];
let side = 'right';
let connected = false;
let editing = false;
let busy = false;
let selectedCard;

const tiles = numbers.map(id => {
  const tile = element('button', 'desk-tile');
  tile.type = 'button';
  tile.dataset.slot = id;
  tile.append(element('strong', 'desk-number', id), element('span', 'desk-label'));
  tile.setAttribute('aria-disabled', 'true');
  tile.addEventListener('click', () => {
    if (tile.getAttribute('aria-disabled') === 'true') return;
    if (editing) editCard(cards[id - 1]);
    else void command({ action: 'open', id });
  });
  board.append(tile);
  return tile;
});

function render() {
  const opened = cards.filter(card => card.open).length;
  counter.textContent = `Открыто ${opened} из ${numbers.length}`;
  reset.disabled = !connected || !opened || busy;
  const sourceCard = cards[selectedCard?.id - 1];
  const targetCard = cards[Number(slot.value) - 1];
  for (const option of slot.options) option.disabled = Boolean(cards[Number(option.value) - 1]?.open);
  save.disabled = !connected || busy || imageEditor.loading || !sourceCard || sourceCard.open || !targetCard || targetCard.open;
  slot.disabled = busy || !connected;
  cancelEdit.disabled = busy;
  sideSelect.disabled = !connected || busy;
  sideSelect.value = side;
  connection.textContent = connected ? 'Пульт подключён' : 'Подключение к игре…';
  connection.dataset.online = String(connected);
  for (const [index, tile] of tiles.entries()) {
    const card = cards[index];
    tile.dataset.open = String(Boolean(card?.open));
    tile.lastElementChild.textContent = card?.open ? 'Открыта' : editing ? card?.text ?? '' : '';
    tile.setAttribute('aria-disabled', String(!connected || busy || Boolean(card?.open)));
    tile.setAttribute('aria-label', card?.open ? `Ячейка ${index + 1} открыта: ${card.text}` :
      editing ? `Изменить ячейку ${index + 1}: ${card?.text ?? ''}` : `Открыть ячейку ${index + 1}`);
  }
}

async function command(payload, onError = actionError) {
  if (!connected || busy) return false;
  busy = true;
  showMessage(onError, '');
  render();
  try {
    await sendCommand('grid', payload);
    return true;
  } catch (error) {
    showMessage(onError, error instanceof TypeError ? 'Проверьте связь с игрой и повторите команду.' : error.message);
    return false;
  } finally {
    busy = false;
    render();
  }
}

function setMode(value) {
  editing = value;
  playMode.setAttribute('aria-pressed', String(!value));
  editMode.setAttribute('aria-pressed', String(value));
  editHint.hidden = !value;
  showMessage(actionError, '');
  render();
}

function editCard(card) {
  selectedCard = card;
  get('card-title').textContent = `Карточка ${card.id}`;
  text.value = card.text;
  slot.replaceChildren(...cards.map(({ id }) => {
    const option = element('option', '', String(id));
    option.value = id;
    return option;
  }));
  slot.value = card.id;
  imageEditor.reset(card.image, card.id, card.framing);
  showMessage(editError, '');
  render();
  cardDialog.showModal();
  slot.focus();
}

playMode.addEventListener('click', () => setMode(false));
editMode.addEventListener('click', () => setMode(true));
slot.addEventListener('change', () => imageEditor.setSlot(Number(slot.value)));
sideSelect.addEventListener('change', () => void command({ action: 'side', side: sideSelect.value }));
reset.addEventListener('click', () => {
  resetDialog.returnValue = '';
  resetDialog.showModal();
});
resetDialog.addEventListener('close', () => {
  if (resetDialog.returnValue === 'reset') void command({ action: 'reset' });
});
cancelEdit.addEventListener('click', () => cardDialog.close());
cardDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
cardDialog.addEventListener('close', () => {
  if (!cardDialog.open) imageEditor.reset();
});
get('card-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (save.disabled) return;
  const payload = {
    action: 'edit', id: selectedCard.id, targetId: Number(slot.value), text: text.value.trim(),
    framing: imageEditor.framing,
  };
  try {
    const image = imageEditor.imageForSave();
    if (image) payload.image = image;
  } catch (error) {
    showMessage(editError, error.message);
    return;
  }
  if (await command(payload, editError)) cardDialog.close();
});

connect('moderator', state => {
  ({ cards, side } = state);
  connected = true;
  if (cardDialog.open && cards[selectedCard.id - 1].open) {
    showMessage(editError, 'Карточку уже открыли. Сбросьте поле, чтобы изменить её.');
  }
  render();
}, () => {
  connected = false;
  render();
});
render();
