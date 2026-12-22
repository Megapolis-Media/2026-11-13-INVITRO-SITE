const banks = {
  grid: ['grid-open', 'grid-reset'],
  poll: ['poll-question', 'poll-correct', 'poll-wrong'],
};
const transitions = ['studio-in', 'studio-out'];

function nextCue(game, previous, state) {
  if (!previous || !state) return;
  if (!state.visible) return previous.visible ? 'studio-out' : undefined;
  if (game === 'poll' && state.roundId && state.roundId !== previous.roundId) return 'poll-question';
  if (!previous.visible) return 'studio-in';
  if (game === 'grid') {
    if (state.cards.some((card, index) => card.open && !previous.cards[index]?.open)) return 'grid-open';
    if (previous.cards.some(card => card.open) && state.cards.every(card => !card.open)) return 'grid-reset';
  }
  if (game === 'poll') {
    if (state.strike && state.strike.id !== previous.strike?.id) return 'poll-wrong';
    if (state.answers.some((answer, index) => answer !== null && previous.answers[index] === null)) {
      return 'poll-correct';
    }
  }
}

function keepOutputActive(context) {
  // The slider's 0 dB setting raises the unscaled noise from about -64 to -52 dBFS RMS.
  const buffer = context.createBuffer(1, context.sampleRate * 8, context.sampleRate);
  const samples = buffer.getChannelData(0);
  const phaseStep = 2 * Math.PI / samples.length;
  let previousNoise = Math.random() - Math.random();
  for (let index = 0; index < samples.length; index += 1) {
    const noise = Math.random() - Math.random();
    const phase = index * phaseStep;
    const level = .00135 + .00025 * Math.sin(2 * phase) + .0002 * Math.sin(5 * phase + 1);
    samples[index] = (noise + .5 * previousNoise) * level;
    previousNoise = noise;
  }
  const source = context.createBufferSource();
  const gain = context.createGain();
  gain.gain.value = 0;
  source.buffer = buffer;
  source.loop = true;
  source.connect(gain).connect(context.destination);
  source.start();
  return gain.gain;
}

export function createDisplayAudio(cues) {
  // The operator's embedded previews are always silent.
  const silent = { play() {}, stop() {}, updateBackground() {} };
  if (window.parent !== window || !window.AudioContext) return silent;

  let context;
  try { context = new window.AudioContext(); }
  catch { return silent; }
  const backgroundGain = keepOutputActive(context);
  const buffers = new Map(cues.map(cue => [
    cue,
    fetch(`/sounds/${cue}.ogg`)
      .then(response => response.ok ? response.arrayBuffer() : Promise.reject())
      .then(data => context.decodeAudioData(data))
      .catch(() => null),
  ]));
  let playing;
  let sequence = 0;
  let noiseGain = 0;

  function resume() {
    if (context.state !== 'running') void context.resume().catch(() => {});
  }
  // Browsers that block autoplay can resume on the display's first interaction.
  resume();
  window.addEventListener('click', resume);
  window.addEventListener('keydown', resume);

  function releaseVoice() {
    if (!playing) return;
    const now = context.currentTime;
    playing.gain.gain.setValueAtTime(1, now);
    playing.gain.gain.linearRampToValueAtTime(0, now + .045);
    playing.source.stop(now + .05);
    playing = undefined;
  }

  function updateBackground(state) {
    const level = state?.backgroundGainDb;
    const nextGain = Number.isFinite(level) && !state.backgroundMuted ? 10 ** ((level + 12) / 20) : 0;
    if (nextGain !== noiseGain) {
      noiseGain = nextGain;
      const now = context.currentTime;
      const currentGain = backgroundGain.value;
      backgroundGain.cancelScheduledValues(now);
      backgroundGain.setValueAtTime(currentGain, now);
      backgroundGain.linearRampToValueAtTime(nextGain, now + .08);
    }
  }

  async function play(cue) {
    if (context.state !== 'running') return;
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

  return {
    updateBackground,
    play,
    stop() {
      sequence += 1;
      releaseVoice();
    },
  };
}

export function displaySound(game) {
  const audio = createDisplayAudio([...transitions, ...(banks[game] ?? [])]);
  let previous;
  return state => {
    audio.updateBackground(state);
    const cue = nextCue(game, previous, state);
    previous = state;
    if (cue) void audio.play(cue);
  };
}
