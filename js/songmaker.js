// Song Maker — a compact 16-step sequencer with live playback and WAV export.
// The same step scheduler is used for live Web Audio and OfflineAudioContext rendering.

const STORAGE_KEY = 'airwave_songmaker_v1';

export const ROWS = [
  { id: 'kick', label: 'Kick', color: '#ff8a5b' },
  { id: 'snare', label: 'Snare', color: '#ffcf5b' },
  { id: 'hat', label: 'Hi-Hat', color: '#d8ff4f' },
  { id: 'clap', label: 'Clap', color: '#65e6c4' },
  { id: 'bass', label: 'Bass', color: '#6db8ff' },
  { id: 'lead', label: 'Lead', color: '#d39bff' },
];

export const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const SCALES = {
  minor: { label: 'Minor', intervals: [0, 2, 3, 5, 7, 8, 10] },
  major: { label: 'Major', intervals: [0, 2, 4, 5, 7, 9, 11] },
  dorian: { label: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  pentatonic: { label: 'Pentatonic', intervals: [0, 3, 5, 7, 10] },
};

const BASS_SEQ = [0, 0, 2, 0, 4, 0, 2, 3, 0, 0, 2, 0, 5, 4, 2, 1];
const LEAD_SEQ = [0, 4, 2, 5, 3, 4, 1, 2, 0, 4, 2, 5, 6, 4, 2, 1];

const PAT = (s) => s.split('').map((c) => c === 'x' || c === 'X');

export const PRESETS = {
  neon: {
    label: 'Neon Drive', bpm: 108, root: 0, scale: 'minor',
    pattern: {
      kick:  PAT('x...x...x...x...'),
      snare: PAT('....x.......x...'),
      hat:   PAT('x.x.x.x.x.x.x.x.'),
      clap:  PAT('............x...'),
      bass:  PAT('x.x.x.x.x.x.x.x.'),
      lead:  PAT('x..x..x...x..x..'),
    },
  },
  slow: {
    label: 'Slow Sunday', bpm: 80, root: 5, scale: 'major',
    pattern: {
      kick:  PAT('x......x..x.....'),
      snare: PAT('....x.......x...'),
      hat:   PAT('..x...x...x...x.'),
      clap:  PAT('................'),
      bass:  PAT('x..x....x..x....'),
      lead:  PAT('x...x..x....x...'),
    },
  },
  club: {
    label: 'Club Pulse', bpm: 124, root: 9, scale: 'minor',
    pattern: {
      kick:  PAT('x...x...x...x...'),
      snare: PAT('................'),
      hat:   PAT('..x...x...x...x.'),
      clap:  PAT('....x.......x...'),
      bass:  PAT('..x...x...x...x.'),
      lead:  PAT('x..x..x..x..x..x'),
    },
  },
  golden: {
    label: 'Golden Hour', bpm: 92, root: 7, scale: 'major',
    pattern: {
      kick:  PAT('x......x..x.....'),
      snare: PAT('....x.......x...'),
      hat:   PAT('x.x.x.x.x.x.x.x.'),
      clap:  PAT('................'),
      bass:  PAT('x...x...x...x...'),
      lead:  PAT('x..x....x..x....'),
    },
  },
  blank: {
    label: 'Blank canvas', bpm: 100, root: 0, scale: 'minor',
    pattern: Object.fromEntries(ROWS.map((r) => [r.id, Array(16).fill(false)])),
  },
};

function clonePattern(pattern) {
  return Object.fromEntries(ROWS.map((r) => [r.id, (pattern[r.id] || []).slice(0, 16).map(Boolean)]));
}

function defaultSong() {
  const p = PRESETS.neon;
  return {
    title: 'Neon Drive (My Mix)',
    preset: 'neon',
    bpm: p.bpm,
    root: p.root,
    scale: p.scale,
    bars: 8,
    pattern: clonePattern(p.pattern),
  };
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultSong();
    const d = JSON.parse(raw);
    if (!d || !d.pattern) return defaultSong();
    return {
      title: String(d.title || 'Untitled track').slice(0, 80),
      preset: d.preset || 'custom',
      bpm: Math.min(180, Math.max(60, Number(d.bpm) || 108)),
      root: Math.min(11, Math.max(0, Number(d.root) || 0)),
      scale: SCALES[d.scale] ? d.scale : 'minor',
      bars: [4, 8, 16].includes(Number(d.bars)) ? Number(d.bars) : 8,
      pattern: clonePattern(d.pattern),
    };
  } catch (_) {
    return defaultSong();
  }
}

const noiseCache = new WeakMap();
function getNoise(ctx) {
  if (noiseCache.has(ctx)) return noiseCache.get(ctx);
  const len = Math.floor(ctx.sampleRate * 1.2);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, buf);
  return buf;
}

const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const midiToName = (midi) => `${ROOTS[midi % 12]}${Math.floor(midi / 12) - 1}`;

function makeCompressor(ctx) {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 18;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.18;
  comp.connect(ctx.destination);
  return comp;
}

function kick(ctx, dest, t, vel = 1) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(150, t);
  osc.frequency.exponentialRampToValueAtTime(46, t + 0.12);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.9 * vel, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  osc.connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + 0.42);

  const click = ctx.createOscillator();
  const cg = ctx.createGain();
  click.type = 'triangle';
  click.frequency.setValueAtTime(920, t);
  cg.gain.setValueAtTime(0.16 * vel, t);
  cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
  click.connect(cg);
  cg.connect(dest);
  click.start(t);
  click.stop(t + 0.03);
}

function snare(ctx, dest, t, vel = 1) {
  const noise = ctx.createBufferSource();
  noise.buffer = getNoise(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1400;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.42 * vel, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  noise.connect(hp);
  hp.connect(ng);
  ng.connect(dest);
  noise.start(t);
  noise.stop(t + 0.22);

  const osc = ctx.createOscillator();
  const og = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(190, t);
  osc.frequency.exponentialRampToValueAtTime(130, t + 0.08);
  og.gain.setValueAtTime(0.34 * vel, t);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
  osc.connect(og);
  og.connect(dest);
  osc.start(t);
  osc.stop(t + 0.13);
}

function hat(ctx, dest, t, vel = 1) {
  const noise = ctx.createBufferSource();
  noise.buffer = getNoise(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7600;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.17 * vel, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  noise.connect(hp);
  hp.connect(g);
  g.connect(dest);
  noise.start(t);
  noise.stop(t + 0.06);
}

function clap(ctx, dest, t, vel = 1) {
  const noise = ctx.createBufferSource();
  noise.buffer = getNoise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1150;
  bp.Q.value = 1.3;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  [0, 0.012, 0.025].forEach((off) => {
    g.gain.setValueAtTime(0.5 * vel, t + off);
    g.gain.exponentialRampToValueAtTime(0.06 * vel, t + off + 0.011);
  });
  g.gain.setValueAtTime(0.42 * vel, t + 0.038);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.23);
  noise.connect(bp);
  bp.connect(g);
  g.connect(dest);
  noise.start(t);
  noise.stop(t + 0.25);
}

function bass(ctx, dest, t, midi, stepDur, vel = 1) {
  const f = midiToFreq(midi);
  const dur = Math.max(0.12, stepDur * 0.88);
  const osc = ctx.createOscillator();
  const sub = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const g = ctx.createGain();
  const subG = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(f, t);
  sub.type = 'sine';
  sub.frequency.setValueAtTime(f, t);
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(520, t);
  filter.Q.value = 2.2;
  subG.gain.value = 0.5;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.3 * vel, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.2 * vel, t + 0.11);
  g.gain.setValueAtTime(0.2 * vel, t + Math.max(0.03, dur - 0.04));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.07);
  osc.connect(filter);
  filter.connect(g);
  sub.connect(subG);
  subG.connect(g);
  g.connect(dest);
  osc.start(t);
  sub.start(t);
  osc.stop(t + dur + 0.09);
  sub.stop(t + dur + 0.09);
}

function lead(ctx, dest, t, midi, stepDur, vel = 1) {
  const f = midiToFreq(midi);
  const dur = Math.max(0.16, stepDur * 1.05);
  const g = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2400, t);
  filter.Q.value = 0.8;

  const oscA = ctx.createOscillator();
  const oscB = ctx.createOscillator();
  oscA.type = 'triangle';
  oscA.frequency.setValueAtTime(f, t);
  oscB.type = 'sawtooth';
  oscB.frequency.setValueAtTime(f, t);
  oscB.detune.setValueAtTime(5, t);
  const bGain = ctx.createGain();
  bGain.gain.value = 0.28;

  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.19 * vel, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.075 * vel, t + 0.16);
  g.gain.setValueAtTime(0.075 * vel, t + Math.max(0.04, dur - 0.03));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.1);

  oscA.connect(filter);
  oscB.connect(bGain);
  bGain.connect(filter);
  filter.connect(g);
  g.connect(dest);

  // A soft echo makes the lead feel like it is playing in a room, not a test tone.
  const delay = ctx.createDelay(1.2);
  delay.delayTime.value = Math.min(0.42, Math.max(0.16, stepDur * 2.5));
  const feedback = ctx.createGain();
  feedback.gain.value = 0.24;
  const wet = ctx.createGain();
  wet.gain.value = 0.17;
  g.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wet);
  wet.connect(dest);

  oscA.start(t);
  oscB.start(t);
  oscA.stop(t + dur + 0.13);
  oscB.stop(t + dur + 0.13);
}

function encodeWav(buffer) {
  const channels = 2;
  const frames = buffer.length;
  const sampleRate = buffer.sampleRate;
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;

  // Normalise to a healthy level without clipping.
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const gain = peak > 0.001 ? 0.94 / peak : 1;

  const dataSize = frames * channels * 2;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    const l = Math.max(-1, Math.min(1, left[i] * gain));
    const r = Math.max(-1, Math.min(1, right[i] * gain));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }
  return new Blob([ab], { type: 'audio/wav' });
}

export class SongMaker {
  constructor() {
    this.song = loadDraft();
    this.playing = false;
    this.ctx = null;
    this.master = null;
    this.timer = null;
    this.raf = null;
    this.startTime = 0;
    this.nextNoteTime = 0;
    this.absoluteStep = 0;
    this.currentStep = -1;
    this.els = null;
    this.callbacks = {};
    this.onBeforePlay = () => {};
    this.onError = () => {};
  }

  // ---- Song data -----------------------------------------------------------

  getMeta() {
    return { ...this.song, pattern: clonePattern(this.song.pattern) };
  }

  getDuration() {
    return this.song.bars * 4 * (60 / this.song.bpm) + 1.6;
  }

  getStepDur() {
    return 60 / this.song.bpm / 4;
  }

  getNote(row, step) {
    const intervals = SCALES[this.song.scale].intervals;
    const len = intervals.length;
    const degree = row === 'bass' ? BASS_SEQ[step] : LEAD_SEQ[step];
    const base = (row === 'bass' ? 36 : 60) + this.song.root;
    const oct = Math.floor(degree / len);
    const midi = base + oct * 12 + intervals[degree % len];
    return { midi, name: midiToName(midi) };
  }

  _saveDraft() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.song)); } catch (_) { /* ignore */ }
  }

  loadPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    this.stop();
    const keepTitle = this.song.title;
    this.song = {
      ...this.song,
      title: keepTitle,
      preset: name,
      bpm: p.bpm,
      root: p.root,
      scale: p.scale,
      pattern: clonePattern(p.pattern),
    };
    this._saveDraft();
    this._syncControls();
    this.renderGrid();
  }

  clear() {
    this.stop();
    this.song.preset = 'blank';
    ROWS.forEach((r) => { this.song.pattern[r.id] = Array(16).fill(false); });
    this._saveDraft();
    this._syncControls();
    this.renderGrid();
  }

  randomize() {
    this.stop();
    const rnd = (p) => Math.random() < p;
    const pat = {};
    pat.kick = Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? rnd(0.94) : rnd(0.08)));
    pat.snare = Array.from({ length: 16 }, (_, i) => (i === 4 || i === 12 ? rnd(0.92) : rnd(0.04)));
    pat.hat = Array.from({ length: 16 }, (_, i) => (i % 2 === 1 ? rnd(0.7) : rnd(0.34)));
    pat.clap = Array.from({ length: 16 }, (_, i) => (i === 4 || i === 12 ? rnd(0.36) : rnd(0.03)));
    pat.bass = Array.from({ length: 16 }, (_, i) => (i % 2 === 0 ? rnd(0.72) : rnd(0.2)));
    pat.lead = Array.from({ length: 16 }, (_, i) => rnd(0.28));
    // Guarantee at least a pulse in an empty random result.
    if (!pat.kick.some(Boolean)) pat.kick[0] = true;
    if (!pat.bass.some(Boolean)) pat.bass[0] = true;
    this.song.pattern = pat;
    const scaleNames = Object.keys(SCALES);
    this.song.scale = scaleNames[Math.floor(Math.random() * scaleNames.length)];
    this.song.root = Math.floor(Math.random() * 12);
    this.song.preset = 'custom';
    this._saveDraft();
    this._syncControls();
    this.renderGrid();
  }

  // ---- DOM binding ---------------------------------------------------------

  attach(root, callbacks = {}) {
    this.els = {
      root,
      title: root.querySelector('#makerTitle'),
      preset: root.querySelector('#makerPreset'),
      bpm: root.querySelector('#makerBpm'),
      bpmLabel: root.querySelector('#makerBpmLabel'),
      rootNote: root.querySelector('#makerRoot'),
      scale: root.querySelector('#makerScale'),
      bars: root.querySelector('#makerBars'),
      grid: root.querySelector('#makerGrid'),
      play: root.querySelector('#makerPlay'),
      stop: root.querySelector('#makerStop'),
      duration: root.querySelector('#makerDuration'),
      save: root.querySelector('#makerSave'),
      exportBtn: root.querySelector('#makerExport'),
      random: root.querySelector('#makerRandom'),
      clear: root.querySelector('#makerClear'),
    };
    this.callbacks = callbacks;
    const e = this.els;
    if (!e.root) return;

    e.title.value = this.song.title;
    e.title.addEventListener('input', () => {
      this.song.title = e.title.value.slice(0, 80);
      this._saveDraft();
    });
    e.preset.addEventListener('change', () => this.loadPreset(e.preset.value));
    e.bpm.addEventListener('input', () => this._setBpm(Number(e.bpm.value)));
    e.rootNote.addEventListener('change', () => { this.song.root = Number(e.rootNote.value); this.song.preset = 'custom'; this._saveDraft(); this.renderGrid(); });
    e.scale.addEventListener('change', () => { this.song.scale = e.scale.value; this.song.preset = 'custom'; this._saveDraft(); this.renderGrid(); });
    e.bars.addEventListener('change', () => { this.song.bars = Number(e.bars.value); this._saveDraft(); this._syncControls(); });
    e.play.addEventListener('click', () => this.play());
    e.stop.addEventListener('click', () => this.stop());
    e.random.addEventListener('click', () => this.randomize());
    e.clear.addEventListener('click', () => this.clear());
    e.save.addEventListener('click', () => this.callbacks.onSave?.());
    e.exportBtn.addEventListener('click', () => this.callbacks.onExport?.());

    e.grid.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.step');
      if (!btn) return;
      const row = btn.dataset.row;
      const step = Number(btn.dataset.step);
      if (!this.song.pattern[row] || !Number.isInteger(step)) return;
      this.song.pattern[row][step] = !this.song.pattern[row][step];
      this.song.preset = 'custom';
      this._saveDraft();
      this._paintStep(row, step);
    });

    this._syncControls();
    this.renderGrid();
    this._updateTransport();
  }

  detach() {
    this.stop();
    this.els = null;
    this.callbacks = {};
  }

  _setBpm(value) {
    const bpm = Math.min(180, Math.max(60, Math.round(Number(value) || 100)));
    const wasPlaying = this.playing;
    if (wasPlaying) this.stop();
    this.song.bpm = bpm;
    this.song.preset = 'custom';
    this._saveDraft();
    if (this.els) {
      this.els.bpm.value = String(bpm);
      this.els.bpmLabel.textContent = `${bpm} BPM`;
      if (this.els.duration) this.els.duration.textContent = `${this.getDuration().toFixed(1)} sec`;
    }
  }

  _syncControls() {
    const e = this.els;
    if (!e) return;
    e.preset.value = PRESETS[this.song.preset] ? this.song.preset : 'neon';
    // "custom" has no option: show the closest neutral label.
    if (!PRESETS[this.song.preset]) e.preset.value = 'custom';
    e.bpm.value = String(this.song.bpm);
    e.bpmLabel.textContent = `${this.song.bpm} BPM`;
    e.rootNote.value = String(this.song.root);
    e.scale.value = this.song.scale;
    e.bars.value = String(this.song.bars);
    if (e.duration) e.duration.textContent = `${this.getDuration().toFixed(1)} sec`;
  }

  _paintStep(row, step) {
    if (!this.els) return;
    const btn = this.els.grid.querySelector(`.step[data-row="${row}"][data-step="${step}"]`);
    if (!btn) return;
    const on = !!this.song.pattern[row]?.[step];
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', String(on));
    const noteEl = btn.querySelector('.step__note');
    if (noteEl) noteEl.textContent = on && (row === 'bass' || row === 'lead') ? this.getNote(row, step).name : '';
  }

  renderGrid() {
    if (!this.els) return;
    ROWS.forEach((row) => {
      for (let s = 0; s < 16; s++) this._paintStep(row.id, s);
    });
  }

  // ---- Live playback -------------------------------------------------------

  async play() {
    if (this.playing) return;
    this.onBeforePlay?.();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      this.onError('This browser does not support the Web Audio API.');
      return;
    }
    try {
      if (!this.ctx) this.ctx = new AC();
      await this.ctx.resume();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.72;
      this.master.connect(this.ctx.destination);

      this.playing = true;
      this.absoluteStep = 0;
      this.currentStep = -1;
      this.nextNoteTime = this.ctx.currentTime + 0.08;
      this.startTime = this.nextNoteTime;
      this.timer = setInterval(() => this._scheduler(), 25);
      this._rafLoop();
      this._updateTransport();
    } catch (err) {
      console.warn(err);
      this.onError('Could not start the song maker audio. Tap Play once more.');
    }
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = null;
    }
    if (this.master && this.ctx) {
      const old = this.master;
      const now = this.ctx.currentTime;
      try {
        old.gain.cancelScheduledValues(now);
        old.gain.setTargetAtTime(0, now, 0.025);
      } catch (_) { /* ignore */ }
      setTimeout(() => { try { old.disconnect(); } catch (_) { /* ignore */ } }, 220);
      this.master = null;
    }
    this.playing = false;
    this.currentStep = -1;
    this._clearPlayhead();
    this._updateTransport();
  }

  _scheduler() {
    if (!this.playing || !this.ctx || !this.master) return;
    const stepDur = this.getStepDur();
    while (this.nextNoteTime < this.ctx.currentTime + 0.12) {
      this._scheduleStep(this.absoluteStep % 16, this.nextNoteTime, this.ctx, this.master, stepDur);
      this.nextNoteTime += stepDur;
      this.absoluteStep++;
    }
  }

  _rafLoop() {
    if (!this.playing || !this.ctx) return;
    const elapsed = this.ctx.currentTime - this.startTime;
    const step = elapsed >= 0 ? Math.floor(elapsed / this.getStepDur()) % 16 : -1;
    if (step !== this.currentStep) {
      this.currentStep = step;
      this._paintPlayhead(step);
    }
    this.raf = requestAnimationFrame(() => this._rafLoop());
  }

  _paintPlayhead(step) {
    if (!this.els) return;
    this.els.grid.querySelectorAll('.step.is-playing').forEach((el) => el.classList.remove('is-playing'));
    if (step < 0) return;
    this.els.grid.querySelectorAll(`.step[data-step="${step}"]`).forEach((el) => el.classList.add('is-playing'));
  }

  _clearPlayhead() {
    if (!this.els) return;
    this.els.grid.querySelectorAll('.step.is-playing').forEach((el) => el.classList.remove('is-playing'));
  }

  _updateTransport() {
    if (!this.els) return;
    this.els.play.classList.toggle('is-playing', this.playing);
    this.els.play.innerHTML = this.playing
      ? '<svg><use href="#i-pause"></use></svg><span>Pause</span>'
      : '<svg><use href="#i-play"></use></svg><span>Play loop</span>';
    this.els.stop.disabled = !this.playing;
    if (this.els.save) this.els.save.disabled = false;
  }

  // ---- Scheduling (shared by live + offline) -------------------------------

  _scheduleStep(step, time, ctx, dest, stepDur) {
    const p = this.song.pattern;
    if (p.kick?.[step]) kick(ctx, dest, time, 1);
    if (p.snare?.[step]) snare(ctx, dest, time, 1);
    if (p.hat?.[step]) hat(ctx, dest, time, step % 2 === 0 ? 0.72 : 1);
    if (p.clap?.[step]) clap(ctx, dest, time, 1);
    if (p.bass?.[step]) bass(ctx, dest, time, this.getNote('bass', step).midi, stepDur, 1);
    if (p.lead?.[step]) lead(ctx, dest, time, this.getNote('lead', step).midi, stepDur, 1);
  }

  async renderWav() {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Offline) throw new Error('This browser cannot render audio for export.');
    const sr = 44100;
    const stepDur = this.getStepDur();
    const totalSteps = this.song.bars * 16;
    const duration = totalSteps * stepDur + 1.5;
    const ctx = new Offline(2, Math.ceil(sr * duration), sr);
    const comp = makeCompressor(ctx);
    const fade = ctx.createGain();
    const fadeStart = Math.max(0, duration - 0.5);
    fade.gain.setValueAtTime(1, 0);
    fade.gain.setValueAtTime(1, fadeStart);
    fade.gain.linearRampToValueAtTime(0.0001, duration - 0.02);
    comp.connect(fade);
    fade.connect(ctx.destination);
    for (let s = 0; s < totalSteps; s++) {
      this._scheduleStep(s % 16, 0.03 + s * stepDur, ctx, comp, stepDur);
    }
    const buffer = await ctx.startRendering();
    return encodeWav(buffer);
  }
}
