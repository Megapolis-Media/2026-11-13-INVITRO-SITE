const banks = {
  grid: ['grid-open', 'grid-finale', 'grid-reset'],
  poll: ['poll-question', 'poll-correct', 'poll-wrong'],
};

function nextCue(game, previous, state) {
  if (!previous || !state?.visible) return;
  if (game === 'grid' && previous.visible) {
    const opened = state.cards.filter((card, index) => card.open && !previous.cards[index]?.open);
    if (opened.some(card => card.id === state.cards.length)) return 'grid-finale';
    if (opened.length) return 'grid-open';
    if (previous.cards.some(card => card.open) && state.cards.every(card => !card.open)) return 'grid-reset';
  }
  if (game === 'poll') {
    if (state.strike && state.strike.id !== previous.strike?.id) return 'poll-wrong';
    if (state.roundId && state.roundId !== previous.roundId) return 'poll-question';
    if (previous.visible && state.answers.some((answer, index) => answer !== null && previous.answers[index] === null)) {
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

  function setEnabled(value) {
    enabled = value;
    if (!enabled) {
      sequence++;
      playing?.stop();
      playing = undefined;
      return;
    }
    if (!window.AudioContext) return;
    context ??= new AudioContext();
    void context.resume().catch(() => {});
    for (const cue of games.flatMap(game => banks[game] ?? [])) {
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
    playing?.stop();
    const voice = context.createBufferSource();
    voice.buffer = buffer;
    voice.connect(context.destination);
    voice.onended = () => { if (playing === voice) playing = undefined; };
    playing = voice;
    voice.start();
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
