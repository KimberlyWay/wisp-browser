// Звуки те же, что на mywisp.uk: собираются на ходу, аудиофайлов нет.
const Sound = (() => {
  const STEPS = [76, 79, 84, 88, 91], TABS = [79, 84, 86, 88, 91, 93], BULBS = [2350, 2790, 3130, 3520];
  const CHORDS = [[84, 88, 91, 96], [81, 84, 88, 93], [79, 86, 91, 95], [79, 84, 88, 91]];
  const hz = (note) => 440 * 2 ** ((note - 69) / 12);

  // gain — громкость, room — эхо, group — новый звук глушит прежний из той же группы (poly — не глушит), gap — не чаще, мс
  const VOICES = {
    click: { gain: 0.826, room: 0.09, group: 'ui', gap: 50, make(k, out, t) {
      for (const [m, v, len] of [[1, 0.2, 0.6], [2.32, 0.06, 0.3], [4.1, 0.025, 0.14]]) k.tone(out, hz(84) * m, t, v, len, 0.002);
      k.hiss(out, 'highpass', 6500, t, 0.04, 0.02);
    } },
    tab: { gain: 0.796, room: 0.09, group: 'ui', gap: 50, make(k, out, t, p) { k.ice(out, TABS[(p.k || 0) % 6], t, 0.2, 0.6); } },
    open: { gain: 0.975, room: 0.1, group: 'ui', gap: 90, make(k, out, t) {
      k.hiss(out, 'bandpass', 1500, t, 0.07, 0.16, 0.01, 4200); k.ice(out, 79, t + 0.09, 0.13, 0.35); k.ice(out, 84, t + 0.2, 0.17, 0.7);
    } },
    shut: { gain: 0.971, room: 0.08, group: 'ui', gap: 90, make(k, out, t) {
      k.hiss(out, 'bandpass', 3200, t, 0.05, 0.14, 0.01, 1200); k.ice(out, 84, t + 0.03, 0.14, 0.3); k.ice(out, 79, t + 0.13, 0.15, 0.5);
    } },
    up: { gain: 0.827, room: 0.08, group: 'ui', gap: 60, make(k, out, t) { k.ice(out, 79, t, 0.14, 0.25); k.ice(out, 84, t + 0.075, 0.16, 0.45); } },
    down: { gain: 0.774, room: 0.08, group: 'ui', gap: 60, make(k, out, t) { k.ice(out, 84, t, 0.14, 0.25); k.ice(out, 79, t + 0.075, 0.16, 0.4); } },
    nope: { gain: 1.07, room: 0.05, group: 'ui', gap: 0, make(k, out, t) { k.tone(out, hz(67), t, 0.2, 0.18, 0.006); k.tone(out, hz(64), t + 0.13, 0.2, 0.3, 0.006); } },
    on: { gain: 0.714, room: 0.12, group: 'ui', gap: 0, make(k, out, t) { [79, 84, 88, 91].forEach((n, i) => k.ice(out, n, t + 0.085 * i, 0.14, 0.7)); } },
    off: { gain: 1.08, room: 0.06, group: 'ui', gap: 0, make(k, out, t) { k.ice(out, 84, t, 0.14, 0.2); k.ice(out, 76, t + 0.08, 0.15, 0.25); } },
    level: { gain: 1.09, room: 0.06, group: 'level', gap: 110, make(k, out, t) { k.ice(out, 84, t, 0.2, 0.35); } },
    chime: { gain: 0.702, room: 0.14, group: 'chime', gap: 900, make(k, out, t) { [72, 79, 84, 88, 91].forEach((n, i) => k.ice(out, n, t + 0.1 * i, 0.13, 0.9)); } },
    bulb: { gain: 0.452, room: 0.07, group: 'bulb', gap: 25, poly: true, make(k, out, t, p) {
      const f = BULBS[p.k % 4];
      k.tone(out, f, t, 0.26, 0.32); k.tone(out, 2.76 * f, t, 0.06, 0.12, 0.002); k.hiss(out, 'highpass', 5000, t, 0.06, 0.03);
    } },
    slip: { gain: 0.357, room: 0.08, group: 'slip', gap: 80, make(k, out, t, p) { k.ice(out, STEPS[p.k % 5], t, 0.2, 0.4); } },
    tap: { gain: 0.634, room: 0.08, group: 'photo', gap: 0, make(k, out, t, p) { k.ice(out, CHORDS[p.c % 4][1], t, 0.2, 0.4); } },
    tug: { gain: 0.767, room: 0.08, group: 'photo', gap: 0, make(k, out, t, p) { k.ice(out, CHORDS[p.c % 4][p.k % 4], t, 0.2, 0.38); } },
    loose: { gain: 0.728, room: 0.12, group: 'photo', gap: 0, make(k, out, t, p) {
      CHORDS[p.c % 4].slice(0, p.n || 4).forEach((n, i) => { k.tone(out, hz(n), t + 0.065 * i, 0.13, 0.5); k.tone(out, 2 * hz(n), t + 0.065 * i, 0.035, 0.18, 0.002); });
      for (let i = 0; i < 3; i++) k.tone(out, 2900 + 1500 * Math.random(), t + 0.26 + 0.06 * i, 0.018, 0.14, 0.002);
    } },
    snow: { gain: 1.17, room: 0.05, group: 'snow', gap: 300, make(k, out, t) {
      k.hiss(out, 'lowpass', 2600, t, 0.2, 0.34, 0.02, 500);
      for (let i = 0; i < 6; i++) k.hiss(out, 'bandpass', 3000 + 2500 * Math.random(), t + 0.06 + 0.4 * Math.random(), 0.07, 0.025, 0.002, 0, 3);
    } },
  };

  // Из чего собраны звуки: тон, шорох и «льдинка».
  function kit(ctx, exit) {
    const rate = ctx.sampleRate, noise = ctx.createBuffer(1, Math.round(1.5 * rate), rate), grain = noise.getChannelData(0);
    for (let i = 0; i < grain.length; i++) grain[i] = 2 * Math.random() - 1;
    const len = Math.round(0.8 * rate), hall = ctx.createBuffer(2, len, rate), echo = ctx.createConvolver();
    for (let c = 0; c < 2; c++) {
      const data = hall.getChannelData(c);
      for (let i = 0; i < len; i++) data[i] = (2 * Math.random() - 1) * (1 - i / len) ** 3.2;
    }
    echo.buffer = hall;
    echo.connect(exit);
    const swell = (param, t, v, rise, fall) => { param.setValueAtTime(1e-4, t); param.exponentialRampToValueAtTime(v, t + rise); param.exponentialRampToValueAtTime(1e-4, t + rise + fall); };
    const k = {
      tone(out, freq, t, v, fall, rise = 0.003) {
        const osc = ctx.createOscillator(), amp = ctx.createGain();
        osc.frequency.setValueAtTime(freq, t);
        swell(amp.gain, t, v, rise, fall);
        osc.connect(amp).connect(out);
        osc.start(t); osc.stop(t + rise + fall + 0.03);
      },
      hiss(out, type, freq, t, v, fall, rise = 0.002, to = 0, q = 0.9) {
        const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), amp = ctx.createGain();
        src.buffer = noise; src.loop = true;
        filter.type = type; filter.Q.value = q;
        filter.frequency.setValueAtTime(freq, t);
        if (to) filter.frequency.exponentialRampToValueAtTime(to, t + rise + fall);
        swell(amp.gain, t, v, rise, fall);
        src.connect(filter).connect(amp).connect(out);
        src.start(t, Math.random()); src.stop(t + rise + fall + 0.03);
      },
      ice(out, note, t, v, fall) {
        k.tone(out, hz(note), t, v, fall);
        k.tone(out, 2.76 * hz(note), t, 0.26 * v, 0.3 * fall, 0.002);
        k.tone(out, 5.4 * hz(note), t, 0.08 * v, 0.11 * fall, 0.002);
      },
    };
    return (voice, p, t) => {
      const amp = ctx.createGain(), wet = ctx.createGain();
      let side = amp;
      amp.gain.value = voice.gain * (p.v || 1);
      if (p.x) { // звук слышен с той стороны, где рука
        side = ctx.createStereoPanner();
        side.pan.value = Math.max(-0.5, Math.min(0.5, p.x / innerWidth - 0.5));
        amp.connect(side);
      }
      wet.gain.value = voice.room;
      side.connect(exit);
      side.connect(wet).connect(echo);
      voice.make(k, amp, t, p);
      return amp;
    };
  }

  const saved = parseInt(localStorage.getItem('volume'), 10);
  let on = localStorage.getItem('sound') !== '0', volume = saved >= 0 && saved <= 100 ? saved : 30;
  let ctx = null, main = null, strike = null, sleep = 0;
  const last = {}, live = {};
  const loud = () => (volume / 100) ** 1.6;

  async function play(name, p = {}) {
    const voice = VOICES[name], now = performance.now();
    if (!on || !volume || document.hidden || now - (last[voice.group] ?? -1e9) < voice.gap) return;
    if (name === 'off' && now - last.nope < 400) return; // про ошибку уже сказали
    if (name === 'bulb') { // быстрый перебор лампочек тише
      const rest = now - (last.bulb ?? -1e9);
      p.v = rest < 60 ? 0.35 : rest < 220 ? 0.5 : rest < 450 ? 0.72 : 1;
    }
    last[voice.group] = last[name] = now;
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      main = ctx.createGain();
      main.gain.value = loud();
      main.connect(ctx.destination);
      strike = kit(ctx, main);
    }
    clearTimeout(sleep);
    sleep = setTimeout(() => ctx.suspend(), 5000); // в тишине не тратим процессор
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
    if (ctx.state !== 'running' || performance.now() - now > 600) return;
    const t = ctx.currentTime + 0.004, old = live[voice.group]?.gain;
    if (old && !voice.poly) { old.cancelScheduledValues(t); old.setTargetAtTime(0, t, voice.group === 'chime' ? 0.12 : 0.05); }
    live[voice.group] = strike(voice, p, t);
  }

  return {
    play,
    get on() { return on; },
    get volume() { return volume; },
    turn(next) {
      if (!next) play('off');
      on = next;
      localStorage.setItem('sound', on ? '1' : '0');
      if (on) play('on');
    },
    level(next) {
      volume = next;
      localStorage.setItem('volume', volume);
      main?.gain.setTargetAtTime(loud(), ctx.currentTime, 0.02);
      play('level');
    },
  };
})();
