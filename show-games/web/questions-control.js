import { element, message, sendCommand, subscribe } from './broadcast.js';

const $ = id => document.getElementById(id);
const id = 'poll';
const catalog = $('catalog');
const dialog = $('question-dialog');
const answerFields = $('answer-fields');
const error = $('action-error');
const formError = $('form-error');
let state;
let online = false;
let busy = false;
let editing;
let catalogSignature = '';
let lastStrike;
let flashTimer;

function command(action, fields, target) {
  return submit({ action, ...fields }, target);
}

async function submit(payload, target = error) {
  if (!online || busy) return false;
  busy = true;
  updateButtons();
  message(target, '');
  try {
    await sendCommand(id, payload);
    return true;
  } catch (failure) {
    message(target, failure.message);
    return false;
  } finally {
    busy = false;
    updateButtons();
  }
}

function updateButtons() {
  const active = state?.visible && state.round;
  const ready = online && !busy;
  $('add').disabled = $('save').disabled = $('delete').disabled = !ready;
  $('cancel').disabled = busy;
  catalog.disabled = $('edit').disabled = $('show').disabled = !ready || !catalog.value;
  $('side').disabled = !ready;
  $('toggle').disabled = !ready || !state?.round;
  $('wrong').disabled = !ready || !active;
  for (const option of $('options').children) option.disabled = !ready || !active || option.dataset.locked === 'true';
}

function renderCatalog() {
  const signature = JSON.stringify(state.questions.map(({ id, text }) => [id, text]));
  if (signature === catalogSignature) return;
  catalogSignature = signature;
  const previous = catalog.value;
  catalog.replaceChildren(...state.questions.map(({ id, text }, index) => {
    const option = element('option', '', `${index + 1}. ${text}`);
    option.value = id;
    return option;
  }));
  if (state.questions.some(question => question.id === previous)) catalog.value = previous;
  if (!state.questions.length) {
    const empty = element('option', '', 'Добавьте вопрос');
    empty.value = '';
    catalog.append(empty);
  }
}

function renderRound() {
  const round = state.round;
  const options = $('options');
  $('active-question').textContent = round?.question.text ?? 'Выберите готовый вопрос и покажите его в эфире.';
  $('toggle').textContent = state.visible ? 'Скрыть оверлей' : 'Вернуть в эфир';
  const status = $('live');
  status.dataset.live = state.visible;
  status.textContent = state.visible ? 'В эфире' : 'Скрыт';
  $('side').value = state.side;
  const focused = document.activeElement?.dataset.index;
  options.replaceChildren(...(round?.question.answers ?? []).map((answer, index) => {
    const opened = round.opened.includes(index);
    const button = element('button', 'option');
    button.type = 'button';
    button.dataset.index = index;
    button.dataset.locked = String(opened);
    button.setAttribute('aria-pressed', String(opened));
    button.dataset.kind = opened ? 'opened' : '';
    button.append(element('span', 'number', String(index + 1)));
    button.append(element('span', '', answer));
    if (opened) button.append(element('span', 'option-label', 'Открыт'));
    button.addEventListener('click', () => void command('open-answer', { index }));
    return button;
  }));
  updateButtons();
  if (focused !== undefined) options.querySelector(`[data-index="${focused}"]:not(:disabled)`)?.focus();
  const strike = round?.strike;
  if (state.visible && strike && Date.now() - strike.at < 950 && lastStrike !== strike.id) {
    lastStrike = strike.id;
    const wrong = $('wrong');
    clearTimeout(flashTimer);
    wrong.classList.remove('flashing');
    void wrong.offsetWidth;
    wrong.classList.add('flashing');
    flashTimer = setTimeout(() => wrong.classList.remove('flashing'), 850);
  }
}

function placeAnswer(value = '') {
  const row = element('div', 'answer-field');
  const label = element('label', 'answer-label');
  const caption = element('span', 'answer-caption');
  const input = element('input');
  input.type = 'text';
  input.maxLength = 60;
  input.required = true;
  input.value = value;
  label.append(caption, input);
  const remove = element('button', 'remove-answer', 'Убрать');
  remove.type = 'button';
  remove.addEventListener('click', () => { row.remove(); syncAnswerFields(); });
  row.append(label, remove);
  answerFields.append(row);
  syncAnswerFields();
  return input;
}

function syncAnswerFields() {
  const rows = [...answerFields.children];
  for (const [index, row] of rows.entries()) {
    row.querySelector('.answer-caption').textContent = `Ответ ${index + 1}`;
    const remove = row.querySelector('button');
    remove.disabled = rows.length <= 1;
    remove.setAttribute('aria-label', `Убрать ответ ${index + 1}`);
  }
  $('add-answer').disabled = rows.length >= 12;
}

function openEditor(question) {
  editing = question;
  $('dialog-title').textContent = question ? 'Редактировать вопрос' : 'Новый вопрос';
  $('text').value = question?.text ?? '';
  $('delete').hidden = !question;
  answerFields.replaceChildren();
  for (const answer of question?.answers ?? ['', '', '']) placeAnswer(answer);
  message(formError, '');
  dialog.showModal();
  $('text').focus();
}

$('add').addEventListener('click', () => openEditor(null));
$('edit').addEventListener('click', () => openEditor(state.questions.find(question => question.id === catalog.value)));
$('show').addEventListener('click', () => void command('question', { id: catalog.value }));
$('add-answer').addEventListener('click', () => placeAnswer().focus());
$('cancel').addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
$('wrong').addEventListener('click', () => void command('wrong'));
$('toggle').addEventListener('click', () => void command('visibility', { visible: !state.visible }));
$('side').addEventListener('change', async event => {
  if (!await command('side', { side: event.target.value }) && state) event.target.value = state.side;
});
$('delete').addEventListener('click', async () => {
  if (window.confirm('Удалить этот вопрос из списка?') && await command('delete-question', { id: editing.id }, formError)) dialog.close();
});
$('question-form').addEventListener('submit', async event => {
  event.preventDefault();
  const answers = [...answerFields.querySelectorAll('[type=text]')].map(input => input.value);
  const previous = new Set(state.questions.map(question => question.id));
  if (await command('save-question', { id: editing?.id, text: $('text').value, answers }, formError)) {
    const added = state.questions.find(question => !previous.has(question.id));
    if (added) catalog.value = added.id;
    dialog.close();
  }
});

subscribe(`/${id}/events?view=moderator`, next => {
  online = true;
  state = next;
  renderCatalog();
  renderRound();
}, () => {
  online = false;
  $('live').textContent = 'Нет связи';
  $('live').dataset.live = false;
  updateButtons();
});
