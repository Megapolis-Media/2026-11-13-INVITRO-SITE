import { displayFeed, element, setDisplayVisibility } from './broadcast.js';
import { displaySound } from './game-sound.js';

const placement = document.querySelector('#placement');
const question = document.querySelector('#question');
const answers = document.querySelector('#answers');
const strike = document.querySelector('#strike');
const playSound = displaySound('poll');
let lastStrike;
let strikeTimer;
let lastRound;
let rows = [];

function renderAnswers(state) {
  const newRound = lastRound !== state.roundId || question.textContent !== state.question ||
    rows.length !== state.answers.length;
  if (newRound) {
    const announce = lastRound !== undefined && state.visible;
    lastRound = state.roundId;
    question.classList.remove('cast-question-reveal');
    if (announce) void question.offsetWidth;
    question.classList.toggle('cast-question-reveal', announce);
    question.textContent = state.question;
    answers.classList.toggle('cast-answers-dense', state.answers.length >= 9);
    rows = state.answers.map((_, index) => {
      const item = element('li', 'cast-answer');
      if (announce) {
        item.classList.add('cast-answer-tune');
        item.style.setProperty('--tune-delay', `${index * 24}ms`);
      }
      const text = element('span', 'cast-answer-text');
      item.append(element('span', 'cast-index', String(index + 1)), text);
      return { item, text };
    });
    answers.replaceChildren(...rows.map(({ item }) => item));
  }
  for (const [index, answer] of state.answers.entries()) {
    const { item, text } = rows[index];
    if (!newRound && item.classList.contains('cast-closed') && answer !== null) {
      item.classList.remove('cast-answer-tune');
      item.classList.add('cast-answer-reveal');
    }
    item.classList.toggle('cast-closed', answer === null);
    if (text.textContent !== (answer ?? '')) text.textContent = answer ?? '';
  }
}

displayFeed('poll', state => {
  playSound(state);
  setDisplayVisibility(placement, state.visible && Boolean(state.question));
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
