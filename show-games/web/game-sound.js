const banks = {
  grid: ['grid-open', 'grid-finale', 'grid-reset'],
  poll: ['poll-question', 'poll-correct', 'poll-wrong'],
};
const transitions = ['studio-in', 'studio-out'];

function nextCue(game, previous, state) {
  if (!previous || !state) return;
  if (!state.visible) return previous.visible ? 'studio-out' : undefined;
  if (game === 'poll' && state.roundId && state.roundId !== previous.roundId) return 'poll-question';
  if (!previous.visible) return 'studio-in';
  if (game === 'grid') {
    const opened = state.cards.filter((card, index) => card.open && !previous.cards[index]?.open);
    if (opened.some(card => card.id === state.cards.length)) return 'grid-finale';
    if (opened.length) return 'grid-open';
    if (previous.cards.some(card => card.open) && state.cards.every(card => !card.open)) return 'grid-reset';
  }
  if (game === 'poll') {
    if (state.strike && state.strike.id !== previous.strike?.id) return 'poll-wrong';
    if (state.answers.some((answer, index) => answer !== null && previous.answers[index] === null)) {
      return 'poll-correct';
    }
  }
}

export function createGameSound(games) {
  const previous = new Map();
  const buffers = new Map();
  let context;
  let playing;
  let enabled = false;
  let sequence = 0;

  function releaseVoice() {
    if (!playing) return;
    const now = context.currentTime;
    playing.gain.gain.setValueAtTime(1, now);
    playing.gain.gain.linearRampToValueAtTime(0, now + .045);
    playing.source.stop(now + .05);
    playing = undefined;
  }

  function setEnabled(value) {
    enabled = value;
    if (!enabled) {
      sequence++;
      releaseVoice();
      return;
    }
    if (!window.AudioContext) return;
    context ??= new AudioContext();
    void context.resume().catch(() => {});
    for (const cue of [...transitions, ...games.flatMap(game => banks[game] ?? [])]) {
      if (buffers.has(cue)) continue;
      buffers.set(cue, fetch(`/sounds/${cue}.ogg`)
        .then(response => response.ok ? response.arrayBuffer() : Promise.reject())
        .then(data => context.decodeAudioData(data))
        .catch(() => null));
    }
  }

  async function update(game, state) {
    const cue = nextCue(game, previous.get(game), state);
    previous.set(game, state);
    if (!enabled || !cue || context?.state !== 'running') return;
    const request = ++sequence;
    const buffer = await buffers.get(cue);
    if (!buffer || request !== sequence || context.state !== 'running') return;
    releaseVoice();
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.connect(gain).connect(context.destination);
    const voice = { source, gain };
    source.onended = () => { if (playing === voice) playing = undefined; };
    playing = voice;
    source.start();
  }

  return { setEnabled, update };
}

export function displaySound(game) {
  if (window.parent !== window || new URLSearchParams(location.search).get('audio') !== '1') return () => {};
  const sound = createGameSound([game]);
  sound.setEnabled(true);
  window.addEventListener('click', () => sound.setEnabled(true), { once: true });
  return state => void sound.update(game, state);
}
