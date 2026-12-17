import { randomUUID } from 'node:crypto';
import { RequestError } from './http.mjs';
import { createLiveGame, overlaySide } from './live-game.mjs';

const questionLimit = 140;
const answerLimit = 60;
const maximumAnswers = 12;

function text(value, limit, label) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > limit) {
    throw new RequestError(422, `${label} должен содержать от 1 до ${limit} символов.`);
  }
  return value.trim();
}

function question(value, id) {
  if (!Array.isArray(value?.answers) || value.answers.length < 1 || value.answers.length > maximumAnswers) {
    throw new RequestError(422, `Добавьте от 1 до ${maximumAnswers} ответов.`);
  }
  return {
    id, text: text(value.text, questionLimit, 'Вопрос'),
    answers: value.answers.map(answer => text(answer, answerLimit, 'Ответ')),
  };
}

function requireRound(round, visible) {
  if (!round || !visible) throw new RequestError(409, 'Сначала покажите вопрос.');
  return round;
}

function selectAnswer(round, selected) {
  if (!Number.isInteger(selected) || selected < 0 || selected >= round.question.answers.length) {
    throw new RequestError(422, 'Выберите ответ из списка.');
  }
  return selected;
}

function catalogChange(state, command) {
  const existing = state.questions.findIndex(item => item.id === command.id);
  if (command.action === 'delete-question') {
    if (existing < 0) throw new RequestError(404, 'Вопрос уже удалён.');
    return { ...state, questions: state.questions.filter(item => item.id !== command.id) };
  }
  if (command.id && existing < 0) throw new RequestError(404, 'Вопрос уже удалён.');
  const updated = question(command, command.id ?? randomUUID());
  return { ...state, questions: existing < 0 ? [...state.questions, updated] : state.questions.with(existing, updated) };
}

function onAction(state, command) {
  const name = command?.action;
  if (name === 'save-question' || name === 'delete-question') return catalogChange(state, command);
  if (name === 'side') return { ...state, side: overlaySide(command.side) };
  if (name === 'question') {
    const active = state.questions.find(item => item.id === command.id);
    if (!active) throw new RequestError(404, 'Выберите сохранённый вопрос.');
    const round = { id: randomUUID(), question: active, opened: [], strike: null };
    return { ...state, round, visible: true };
  }
  const round = requireRound(state.round, state.visible);
  if (name === 'wrong') {
    return { ...state, round: { ...round, strike: { id: randomUUID(), at: Date.now() } } };
  }
  if (name === 'open-answer') {
    const selected = selectAnswer(round, command.index);
    return round.opened.includes(selected) ? state : { ...state, round: { ...round, opened: [...round.opened, selected] } };
  }
  throw new RequestError(422, 'Неизвестная команда.');
}

function publicState({ visible, round, side }) {
  const strike = round?.strike;
  const remaining = strike ? Math.max(0, strike.at + 950 - Date.now()) : 0;
  return {
    visible, side, roundId: round?.id ?? null, question: round?.question.text ?? '',
    answers: round?.question.answers.map((answer, index) => round.opened.includes(index) ? answer : null) ?? [],
    strike: remaining > 0 ? { id: strike.id, remaining } : null,
  };
}

function restore(state) {
  const validQuestion = item => typeof item?.id === 'string' && question(item, item.id);
  if (typeof state?.visible !== 'boolean' || !Array.isArray(state.questions) || !state.questions.every(validQuestion)) {
    throw new Error('Invalid question catalog');
  }
  overlaySide(state.side);
  const round = state.round;
  if (state.visible && round === null) throw new Error('Visible game has no question');
  if (round !== null && (!validQuestion(round?.question)
    || !Array.isArray(round.opened)
    || !round.opened.every(index => Number.isInteger(index) && index >= 0 && index < round.question.answers.length))) {
    throw new Error('Invalid active question');
  }
  return state;
}

const pollExamples = [
  { text: 'Что берут с собой на новогоднюю вечеринку?', answers: ['Подарок', 'Мандарины', 'Хорошее настроение', 'Фотоаппарат', 'Наряд'] },
  { text: 'Что можно увидеть в новогодней телестудии?', answers: ['Ёлку', 'Камеру', 'Гирлянду', 'Микрофон'] },
];
export function createPoll(directory) {
  return createLiveGame(directory, {
    id: 'poll',
    initial: {
      visible: false, round: null, side: 'right',
      questions: pollExamples.map((item, index) => question(item, `demo-${index + 1}`)),
    },
    restore,
    canShow: state => state.round !== null,
    action: onAction,
    publicState,
  });
}
