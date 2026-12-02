// Engine and effects sound, all synthesised with WebAudio oscillators and noise — no audio
// files. The engine is a sawtooth through a lowpass whose pitch follows RPM; drifting adds
// filtered noise screech; countdown beeps and a finish jingle are short oscillator phrases.
// Sound starts on the first user gesture (browser policy) and M mutes everything.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let engineFilter = null;
  let noiseSource = null;
  let noiseGain = null;
  let muted = false;
  let started = false;

  function ensureContext() {
    if (ctx) return true;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return false;
    ctx = new AudioCtor();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);

    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 900;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 60;
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 30;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    engineOsc.connect(engineFilter);
    engineOsc2.connect(subGain);
    subGain.connect(engineFilter);
    engineOsc.start();
    engineOsc2.start();

    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 1400;
    noiseFilter.Q.value = 1.1;
    noiseGain = ctx.createGain();
    noiseGain.gain.value = 0;
    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noiseSource.start();
    return true;
  }

  /** Short oscillator beep (countdown, UI). */
  function beep(frequency, seconds, type, gainValue, delay) {
    if (!ctx || muted) return;
    const start = ctx.currentTime + (delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'square';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(gainValue || 0.18, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + seconds + 0.02);
  }

  return {
    /** Call on any user gesture: creates/resumes the context. */
    unlock() {
      if (ensureContext() && ctx.state === 'suspended') ctx.resume();
      started = true;
    },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    /** Per-frame engine update: pitch from RPM, loudness from throttle, screech while drifting. */
    updateEngine(rpm, throttle, drifting, running) {
      if (!ctx || !started) return;
      const t = ctx.currentTime;
      const freq = 55 + rpm * 210;
      engineOsc.frequency.setTargetAtTime(freq, t, 0.03);
      engineOsc2.frequency.setTargetAtTime(freq * 0.5, t, 0.03);
      engineFilter.frequency.setTargetAtTime(500 + rpm * 1600, t, 0.05);
      engineGain.gain.setTargetAtTime(running ? 0.05 + throttle * 0.075 : 0, t, 0.06);
      noiseGain.gain.setTargetAtTime(drifting && running ? 0.16 : 0, t, 0.05);
    },
    countdownBeep(final) { beep(final ? 880 : 440, final ? 0.4 : 0.16, 'square', 0.2); },
    lapChime() { beep(660, 0.12, 'sine', 0.16); beep(990, 0.16, 'sine', 0.14, 0.09); },
    scrape() { beep(180, 0.08, 'sawtooth', 0.08); },
    finishJingle() {
      [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.22, 'triangle', 0.2, i * 0.13));
    },
    click() { beep(700, 0.05, 'sine', 0.1); },
  };
}
