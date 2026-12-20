const actions = new Set([
  'code', 'verify', 'profile', 'logout', 'heartbeat', 'mediaAccount', 'challenge', 'answer', 'reward', 'emailTicket',
]);

export const isParticipationAction = (action: unknown) =>
  typeof action === 'string' && actions.has(action);

export function isParticipationRead(url: URL) {
  return url.searchParams.has('ticket') || !url.searchParams.get('media');
}
