import { element, message, sendCommand, subscribe } from './broadcast.js';

const $ = id => document.getElementById(id);
const id = location.pathname.split('/').at(-1);
const quiz = id === 'quiz';
const title = quiz ? 'Вопрос на миллион' : 'Опрос';
const letters = ['A', 'B', 'C', 'D'];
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

document.title = `${title} · Пульт ИНВИТРО`;
$('game-title').textContent = title;
$('display-link').href = `/display/${id}`;
$('display-link').target = `invitro-${id}-display`;
$('side-field').hidden = quiz;
$('wrong').hidden = quiz;
$('fifty').hidden = !quiz;
$('reveal').hidden = !quiz;
$('correct-hint').hidden = !quiz;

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
  $('reveal').disabled = !ready || !active || active.revealed || active.selection === null;
  $('fifty').disabled = !ready || !active || active.revealed || active.selection !== null || active.removed?.length > 0;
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
  status.textContent = state.visible ? (quiz && round.revealed ? 'Ответ раскрыт' : 'В эфире') : 'Скрыт';
  if (!quiz) $('side').value = state.side;
  const focused = document.activeElement?.dataset.index;
  options.replaceChildren(...(round?.question.answers ?? []).map((answer, index) => {
    const removed = quiz && round.removed.includes(index);
    const opened = !quiz && round.opened.includes(index);
    const selected = quiz && round.selection === index;
    const correct = quiz && round.revealed && round.question.correct === index;
    const button = element('button', 'option');
    button.type = 'button';
    button.dataset.index = index;
    button.dataset.locked = String(opened || removed || (quiz && round.revealed));
    button.setAttribute('aria-pressed', String(opened || selected));
    button.dataset.kind = correct ? 'correct' : selected ? 'selected' : opened ? 'opened' : removed ? 'removed' : '';
    button.append(element('span', 'number', quiz ? letters[index] : String(index + 1)));
    button.append(element('span', '', answer));
    const label = correct ? 'Правильный' : selected ? 'Выбор гостя' : opened ? 'Открыт' : removed ? 'Убран' : '';
    if (label) button.append(element('span', 'option-label', label));
    button.addEventListener('click', () => void command(quiz ? 'select-answer' : 'open-answer', { index }));
    return button;
  }));
  updateButtons();
  if (focused !== undefined) options.querySelector(`[data-index="${focused}"]:not(:disabled)`)?.focus();
  const strike = round?.strike;
  if (!quiz && state.visible && strike && Date.now() - strike.at < 950 && lastStrike !== strike.id) {
    lastStrike = strike.id;
    const wrong = $('wrong');
    clearTimeout(flashTimer);
    wrong.classList.remove('flashing');
    void wrong.offsetWidth;
    wrong.classList.add('flashing');
    flashTimer = setTimeout(() => wrong.classList.remove('flashing'), 850);
  }
}

function placeAnswer(value = '', correct = false) {
  const row = element('div', 'answer-field');
  const label = element('label', 'answer-label');
  const caption = element('span', 'answer-caption');
  const input = element('input');
  input.type = 'text';
  input.maxLength = 60;
  input.required = true;
  input.value = value;
  label.append(caption, input);
  row.append(label);
  if (quiz) {
    const choice = element('input');
    choice.type = 'radio';
    choice.name = 'correct';
    choice.checked = correct;
    row.append(choice);
  } else {
    const remove = element('button', 'remove-answer', 'Убрать');
    remove.type = 'button';
    remove.addEventListener('click', () => { row.remove(); syncAnswerFields(); });
    row.append(remove);
  }
  answerFields.append(row);
  syncAnswerFields();
  return input;
}

function syncAnswerFields() {
  const rows = [...answerFields.children];
  for (const [index, row] of rows.entries()) {
    const label = quiz ? letters[index] : `Ответ ${index + 1}`;
    row.querySelector('.answer-caption').textContent = label;
    if (quiz) row.querySelector('[type=radio]').setAttribute('aria-label', `Вариант ${label} правильный`);
    else {
      const remove = row.querySelector('button');
      remove.disabled = rows.length <= 1;
      remove.setAttribute('aria-label', `Убрать ответ ${index + 1}`);
    }
  }
  $('add-answer').disabled = rows.length >= 12;
}

function openEditor(question) {
  editing = question;
  $('dialog-title').textContent = question ? 'Редактировать вопрос' : 'Новый вопрос';
  $('text').value = question?.text ?? '';
  $('delete').hidden = !question;
  $('add-answer').hidden = quiz;
  answerFields.replaceChildren();
  const answers = question?.answers ?? Array(quiz ? 4 : 3).fill('');
  for (const [index, answer] of answers.entries()) placeAnswer(answer, question?.correct === index);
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
$('fifty').addEventListener('click', () => void command('fifty-fifty'));
$('reveal').addEventListener('click', () => void command('reveal-answer'));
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
  const correct = [...answerFields.querySelectorAll('[type=radio]')].findIndex(input => input.checked);
  if (quiz && correct < 0) { message(formError, 'Отметьте правильный вариант.'); return; }
  const previous = new Set(state.questions.map(question => question.id));
  if (await command('save-question', { id: editing?.id, text: $('text').value, answers, correct }, formError)) {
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
