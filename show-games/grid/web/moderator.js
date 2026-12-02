import { connect, element, numbers, showMessage } from './shared.js';
import { sendCommand } from '/broadcast.js';

const board = document.querySelector('#board');
const counter = document.querySelector('#counter');
const connection = document.querySelector('#connection');
const actionError = document.querySelector('#action-error');
const playMode = document.querySelector('#play-mode');
const editMode = document.querySelector('#edit-mode');
const editHint = document.querySelector('#edit-hint');
const reset = document.querySelector('#reset');
const resetDialog = document.querySelector('#reset-dialog');
const cardDialog = document.querySelector('#card-dialog');
const picture = document.querySelector('#image');
const preview = document.querySelector('#preview');
const text = document.querySelector('#text');
const editError = document.querySelector('#edit-error');
const save = document.querySelector('#save');
const cancelEdit = document.querySelector('#cancel-edit');
const sideSelect = document.querySelector('#side');
const visibility = document.querySelector('#visibility');
let cards = [];
let side = 'right';
let visible = true;
let connected = false;
let editing = false;
let busy = false;
let selectedCard;
let previewUrl;

const tiles = numbers.map(id => {
  const tile = element('button', 'desk-tile');
  tile.type = 'button';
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
  save.disabled = !connected || busy || cards[selectedCard?.id - 1]?.open === true;
  cancelEdit.disabled = busy;
  sideSelect.disabled = visibility.disabled = !connected || busy;
  sideSelect.value = side;
  visibility.textContent = visible ? 'Скрыть оверлей' : 'Показать оверлей';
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
  document.querySelector('#card-title').textContent = `Карточка ${card.id}`;
  text.value = card.text;
  picture.value = '';
  preview.src = card.image;
  showMessage(editError, '');
  render();
  cardDialog.showModal();
  text.focus();
}

async function resizeImage(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Выберите PNG, JPEG или WebP.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Выберите файл размером до 20 МБ.');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Не удалось открыть выбранное изображение.'); });
  try {
    const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.88);
  } finally {
    bitmap.close();
  }
}

playMode.addEventListener('click', () => setMode(false));
editMode.addEventListener('click', () => setMode(true));
sideSelect.addEventListener('change', () => void command({ action: 'side', side: sideSelect.value }));
visibility.addEventListener('click', () => void command({ action: 'visibility', visible: !visible }));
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
  URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
});
picture.addEventListener('change', () => {
  URL.revokeObjectURL(previewUrl);
  previewUrl = picture.files[0] ? URL.createObjectURL(picture.files[0]) : undefined;
  preview.src = previewUrl ?? selectedCard.image;
});
document.querySelector('#card-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || !connected) return;
  const payload = { action: 'edit', id: selectedCard.id, text: text.value.trim() };
  if (picture.files[0]) {
    busy = true;
    render();
    try {
      payload.image = await resizeImage(picture.files[0]);
    } catch (error) {
      showMessage(editError, error.message);
      return;
    } finally {
      busy = false;
      render();
    }
  }
  if (await command(payload, editError)) cardDialog.close();
});

connect('moderator', state => {
  ({ cards, side, visible } = state);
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
