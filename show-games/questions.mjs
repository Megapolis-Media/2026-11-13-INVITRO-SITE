import { randomInt, randomUUID } from 'node:crypto';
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

function question(value, quiz, id) {
  if (!Array.isArray(value?.answers) || (quiz ? value.answers.length !== 4 : value.answers.length < 1 || value.answers.length > maximumAnswers)) {
    throw new RequestError(422, quiz ? 'Добавьте ровно четыре варианта.' : `Добавьте от 1 до ${maximumAnswers} ответов.`);
  }
  if (quiz && (!Number.isInteger(value.correct) || value.correct < 0 || value.correct > 3)) {
    throw new RequestError(422, 'Выберите правильный ответ.');
  }
  return {
    id, text: text(value.text, questionLimit, 'Вопрос'),
    answers: value.answers.map(answer => text(answer, answerLimit, 'Ответ')),
    ...(quiz ? { correct: value.correct } : {}),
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

function catalogChange(state, command, quiz) {
  const existing = state.questions.findIndex(item => item.id === command.id);
  if (command.action === 'delete-question') {
    if (existing < 0) throw new RequestError(404, 'Вопрос уже удалён.');
    return { ...state, questions: state.questions.filter(item => item.id !== command.id) };
  }
  if (command.id && existing < 0) throw new RequestError(404, 'Вопрос уже удалён.');
  const updated = question(command, quiz, command.id ?? randomUUID());
  return { ...state, questions: existing < 0 ? [...state.questions, updated] : state.questions.with(existing, updated) };
}

function onAction(state, command, quiz) {
  const name = command?.action;
  if (name === 'save-question' || name === 'delete-question') return catalogChange(state, command, quiz);
  if (name === 'side' && !quiz) return { ...state, side: overlaySide(command.side) };
  if (name === 'question') {
    const active = state.questions.find(item => item.id === command.id);
    if (!active) throw new RequestError(404, 'Выберите сохранённый вопрос.');
    const round = quiz
      ? { question: active, selection: null, removed: [], revealed: false }
      : { question: active, opened: [], strike: null };
    return { ...state, round, visible: true };
  }
  const round = requireRound(state.round, state.visible);
  if (!quiz && name === 'wrong') {
    return { ...state, round: { ...round, strike: { id: randomUUID(), at: Date.now() } } };
  }
  if (!quiz && name === 'open-answer') {
    const selected = selectAnswer(round, command.index);
    return round.opened.includes(selected) ? state : { ...state, round: { ...round, opened: [...round.opened, selected] } };
  }
  if (quiz && round.revealed) throw new RequestError(409, 'Ответ уже раскрыт. Выберите следующий вопрос.');
  if (quiz && name === 'select-answer') {
    const selection = selectAnswer(round, command.index);
    if (round.removed.includes(selection)) throw new RequestError(409, 'Этот вариант убран подсказкой.');
    return { ...state, round: { ...round, selection } };
  }
  if (quiz && name === 'reveal-answer') {
    if (round.selection === null) throw new RequestError(409, 'Сначала отметьте вариант гостя.');
    return { ...state, round: { ...round, revealed: true } };
  }
  if (quiz && name === 'fifty-fifty') {
    if (round.selection !== null || round.removed.length !== 0) throw new RequestError(409, 'Подсказка доступна один раз до выбора гостя.');
    const incorrect = [0, 1, 2, 3].filter(index => index !== round.question.correct);
    const keep = incorrect[randomInt(incorrect.length)];
    return { ...state, round: { ...round, removed: incorrect.filter(index => index !== keep) } };
  }
  throw new RequestError(422, 'Неизвестная команда.');
}

function project(state, quiz) {
  const { visible, round, side } = state;
  if (!quiz) {
    const strike = round?.strike;
    const remaining = strike ? Math.max(0, strike.at + 950 - Date.now()) : 0;
    return {
      visible, side, question: round?.question.text ?? '',
      answers: round?.question.answers.map((answer, index) => round.opened.includes(index) ? answer : null) ?? [],
      strike: remaining > 0 ? { id: strike.id, remaining } : null,
    };
  }
  return {
    visible, question: round?.question.text ?? '',
    answers: round?.question.answers.map((answer, index) => round.removed.includes(index) ? null : answer) ?? [],
    selection: round?.selection ?? null,
    correct: round?.revealed ? round.question.correct : null,
  };
}

function restore(state, quiz) {
  const validQuestion = item => typeof item?.id === 'string' && question(item, quiz, item.id);
  if (typeof state?.visible !== 'boolean' || !Array.isArray(state.questions) || !state.questions.every(validQuestion)) {
    throw new Error('Invalid question catalog');
  }
  if (!quiz) overlaySide(state.side);
  const round = state.round;
  if (state.visible && round === null) throw new Error('Visible game has no question');
  if (round !== null && (!validQuestion(round?.question) || (quiz
    ? !Array.isArray(round.removed) || !round.removed.every(index => Number.isInteger(index) && index >= 0 && index < 4 && index !== round.question.correct) ||
      typeof round.revealed !== 'boolean' || (round.selection !== null && (!Number.isInteger(round.selection) || round.selection < 0 || round.selection > 3 || round.removed.includes(round.selection)))
    : !Array.isArray(round.opened) || !round.opened.every(index => Number.isInteger(index) && index >= 0 && index < round.question.answers.length)))) {
    throw new Error('Invalid active question');
  }
  return state;
}

const pollExamples = [
  { text: 'Что берут с собой на новогоднюю вечеринку?', answers: ['Подарок', 'Мандарины', 'Хорошее настроение', 'Фотоаппарат', 'Наряд'] },
  { text: 'Что можно увидеть в новогодней телестудии?', answers: ['Ёлку', 'Камеру', 'Гирлянду', 'Микрофон'] },
];
const quizExamples = [
  { text: 'Какой из этих предметов помогает режиссёру отмечать начало дубля?', answers: ['Хлопушка', 'Софит', 'Штатив', 'Телесуфлёр'], correct: 0 },
  { text: 'На какой планете находится вулкан Олимп?', answers: ['Венера', 'Марс', 'Юпитер', 'Меркурий'], correct: 1 },
];

export function createQuestionGame(directory, id, quiz) {
  return createLiveGame(directory, {
    id,
    initial: {
      visible: false, round: null, ...(quiz ? {} : { side: 'right' }),
      questions: (quiz ? quizExamples : pollExamples).map((item, index) => question(item, quiz, `demo-${index + 1}`)),
    },
    restore: state => restore(state, quiz),
    canShow: state => state.round !== null,
    action: (state, command) => onAction(state, command, quiz),
    publicState: state => project(state, quiz),
  });
}
