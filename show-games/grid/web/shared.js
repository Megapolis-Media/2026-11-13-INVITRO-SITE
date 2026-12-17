import { subscribe } from '/broadcast.js';
export { element, message as showMessage } from '/broadcast.js';

export const numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function connect(view, render, offline) {
  subscribe(`/grid/events?view=${view}`, render, offline);
}
