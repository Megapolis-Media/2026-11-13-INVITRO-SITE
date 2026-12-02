import { displayFeed, element } from './broadcast.js';

const id = location.pathname.split('/').at(-1);
const quiz = id === 'quiz';
const placement = document.querySelector('#placement');
const question = document.querySelector('#question');
const answers = document.querySelector('#answers');
const strike = document.querySelector('#strike');
let lastStrike;
let strikeTimer;
let signature;

document.title = `${quiz ? 'Вопрос на миллион' : 'Опрос'} · Оверлей ИНВИТРО`;
placement.classList.add(quiz ? 'cast-lower' : 'cast-third');

function renderAnswers(state) {
  const key = JSON.stringify([state.question, state.answers, state.selection, state.correct]);
  if (key === signature) return;
  signature = key;
  question.textContent = state.question;
  answers.replaceChildren(...state.answers.map((answer, index) => {
    const item = element('li', 'cast-answer');
    const label = quiz ? 'ABCD'[index] : String(index + 1);
    if (quiz && answer === null) {
      item.classList.add('cast-removed');
      item.setAttribute('aria-hidden', 'true');
    } else {
      item.append(element('span', 'cast-index', label));
      item.append(element('span', 'cast-answer-text', answer ?? ''));
    }
    if (!quiz && answer === null) item.classList.add('cast-closed');
    if (quiz && state.correct === index) {
      item.dataset.result = 'correct';
      item.append(element('span', 'cast-result-label', 'Верный ответ'));
    } else if (quiz && state.selection === index) {
      item.dataset.result = state.correct === null ? 'selected' : 'incorrect';
      item.append(element('span', 'cast-result-label', 'Выбор гостя'));
    }
    return item;
  }));
}

displayFeed(id, state => {
  placement.hidden = !state.visible || !state.question;
  if (!quiz) placement.dataset.side = state.side;
  renderAnswers(state);
  if (!quiz && state.visible && state.strike && lastStrike !== state.strike.id) {
    lastStrike = state.strike.id;
    clearTimeout(strikeTimer);
    strike.hidden = true;
    void strike.offsetWidth;
    strike.hidden = false;
    strikeTimer = setTimeout(() => { strike.hidden = true; }, state.strike.remaining);
  } else if (!state.visible || !state.strike) strike.hidden = true;
});
