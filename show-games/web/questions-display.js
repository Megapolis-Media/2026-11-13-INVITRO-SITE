import { displayFeed, element } from './broadcast.js';

const placement = document.querySelector('#placement');
const question = document.querySelector('#question');
const answers = document.querySelector('#answers');
const strike = document.querySelector('#strike');
let lastStrike;
let strikeTimer;
let signature;

function renderAnswers(state) {
  const key = JSON.stringify([state.question, state.answers]);
  if (key === signature) return;
  signature = key;
  question.textContent = state.question;
  answers.classList.toggle('cast-answers-dense', state.answers.length >= 9);
  answers.replaceChildren(...state.answers.map((answer, index) => {
    const item = element('li', 'cast-answer');
    item.append(element('span', 'cast-index', String(index + 1)));
    item.append(element('span', 'cast-answer-text', answer ?? ''));
    if (answer === null) item.classList.add('cast-closed');
    return item;
  }));
}

displayFeed('poll', state => {
  placement.hidden = !state.visible || !state.question;
  placement.dataset.side = state.side;
  renderAnswers(state);
  if (state.visible && state.strike && lastStrike !== state.strike.id) {
    lastStrike = state.strike.id;
    clearTimeout(strikeTimer);
    strike.hidden = true;
    void strike.offsetWidth;
    strike.hidden = false;
    strikeTimer = setTimeout(() => { strike.hidden = true; }, state.strike.remaining);
  } else if (!state.visible || !state.strike) strike.hidden = true;
});
