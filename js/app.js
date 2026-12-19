import { putAudio, readDuration, resolveSrc } from './db.js';
import {
  state, saveState, THEMES, COVER_PALETTES,
  getStation, getTrack, getTransition, stationsContaining, addTrackToStation,
  removeTrackFromStation, deleteTrack, deleteTransition,
  transitionAfter, modeAfter, setSongTransition,
} from './store.js';
import { RadioPlayer } from './player.js';
import { SongMaker, ROWS, ROOTS, SCALES, PRESETS } from './songmaker.js';
import {
  uid, esc, fmtTime, initials, hashString, clamp, titleFromFilename,
  prettyFilename, downloadBlob,
} from './utils.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const icon = (name, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

const viewRoot = $('#viewRoot');
const modalRoot = $('#modalRoot');
const toastRoot = $('#toastRoot');

const ui = {
  view: 'radio',
  activeStationId: state.settings.selectedStationId || state.stations[0]?.id || null,
  transStationId: state.settings.selectedStationId || state.stations[0]?.id || null,
  librarySearch: '',
  recorderNote: '',
  recElapsed: 0,
};

const player = new RadioPlayer();
const songMaker = new SongMaker();

let previewAudio = null;
let previewId = null;
let modalOnClose = null;

let recorder = null;
let recStream = null;
let recChunks = [];
let recTimer = null;
let recStart = 0;
let recDiscard = false;

const VIEWS = ['radio', 'transitions', 'library', 'maker'];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.innerHTML = `${icon(type === 'error' ? 'x' : type === 'success' ? 'check' : 'wave')}<span>${esc(message)}</span>`;
  toastRoot.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-show'));
  setTimeout(() => {
    el.classList.remove('is-show');
    setTimeout(() => el.remove(), 260);
  }, 3400);
}

function activeStation() {
  let st = getStation(ui.activeStationId);
  if (!st) { st = state.stations[0] || null; ui.activeStationId = st?.id || null; }
  return st;
}

function transStation() {
  let st = getStation(ui.transStationId);
  if (!st) { st = activeStation(); ui.transStationId = st?.id || null; }
  return st;
}

function slugify(text) {
  return String(text || 'airwave-track').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'airwave-track';
}

function isAudioFile(file) {
  return (file.type && file.type.startsWith('audio/')) || /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|weba|webm|aiff?|mp4)$/i.test(file.name);
}

// ---------------------------------------------------------------------------
// Station logo tiles (GTA-style radio station art)
// ---------------------------------------------------------------------------

function stationLogoHTML(st) {
  const name = esc(st.name || 'RADIO');
  if (st.id === 'st-dmenace') {
    return `<svg viewBox="0 0 200 200" role="img" aria-label="${name}">
      <defs>
        <linearGradient id="dm-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9345"/><stop offset=".5" stop-color="#ff4b2b"/><stop offset="1" stop-color="#9c1130"/></linearGradient>
      </defs>
      <rect width="200" height="200" fill="#0f0c0d"/>
      <path d="M0 132 L200 34 L200 200 L0 200 Z" fill="url(#dm-a)"/>
      <g stroke="#0f0c0d" stroke-width="5" opacity=".2"><path d="M-10 152 L210 44"/><path d="M-10 176 L210 68"/><path d="M-10 200 L210 92"/></g>
      <text x="14" y="27" font-family="'Barlow Condensed',sans-serif" font-weight="700" font-size="15" letter-spacing="3" fill="#ffd9a8">RADIO 01</text>
      <g transform="rotate(-7 100 100)">
        <text x="100" y="110" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-style="italic" font-size="50" fill="#0f0c0d" opacity=".55" transform="translate(3 4)" textLength="170" lengthAdjust="spacingAndGlyphs">DMENACE</text>
        <text x="100" y="110" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-style="italic" font-size="50" fill="#fff6e8" stroke="#0f0c0d" stroke-width="2.5" paint-order="stroke" textLength="170" lengthAdjust="spacingAndGlyphs">DMENACE</text>
      </g>
      <text x="100" y="180" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="700" font-size="13.5" letter-spacing="4.5" fill="#2a0b0b">LATE NIGHT · LOUD</text>
    </svg>`;
  }
  if (st.id === 'st-dkids') {
    return `<svg viewBox="0 0 200 200" role="img" aria-label="${name}">
      <defs>
        <linearGradient id="dk-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe75e"/><stop offset="1" stop-color="#ffae2b"/></linearGradient>
      </defs>
      <rect width="200" height="200" fill="url(#dk-a)"/>
      <circle cx="103" cy="96" r="72" fill="#2b8cff"/>
      <circle cx="103" cy="96" r="72" fill="none" stroke="#fff" stroke-width="3.5" opacity=".55"/>
      <g fill="#fff">
        <path d="M30 30 l3.6 8 8.4 1 -6.2 5.4 1.8 8.2 -7.6 -4.4 -7.6 4.4 1.8 -8.2 -6.2 -5.4 8.4 -1z"/>
        <path d="M170 34 l2.8 6.2 6.4.8 -4.8 4.2 1.4 6.2 -5.8 -3.4 -5.8 3.4 1.4 -6.2 -4.8 -4.2 6.4 -.8z"/>
        <path d="M26 146 l2.4 5.2 5.4.6 -4 3.6 1.2 5.2 -5 -2.8 -5 2.8 1.2 -5.2 -4 -3.6 5.4 -.6z"/>
      </g>
      <g transform="rotate(-7 100 100)">
        <text x="100" y="112" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-style="italic" font-size="58" fill="#0b3c8a" opacity=".45" transform="translate(3 4)" textLength="150" lengthAdjust="spacingAndGlyphs">DKIDS</text>
        <text x="100" y="112" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-style="italic" font-size="58" fill="#fff" stroke="#1a63d6" stroke-width="3" paint-order="stroke" textLength="150" lengthAdjust="spacingAndGlyphs">DKIDS</text>
      </g>
      <rect x="54" y="154" width="92" height="24" rx="12" fill="#fff"/>
      <text x="100" y="170.5" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-size="13.5" letter-spacing="2.5" fill="#1a63d6">KIDS RADIO</text>
    </svg>`;
  }
  const t = THEMES[st.theme] || THEMES.ember;
  const tag = esc(String(st.id).replace(/[^a-z0-9]/gi, ''));
  return `<svg viewBox="0 0 200 200" role="img" aria-label="${name}">
    <defs><linearGradient id="gen-${tag}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.a}"/><stop offset="1" stop-color="${t.b}"/></linearGradient></defs>
    <rect width="200" height="200" fill="url(#gen-${tag})"/>
    <circle cx="150" cy="150" r="70" fill="rgba(0,0,0,.18)"/>
    <text x="100" y="128" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-style="italic" font-size="62" fill="#fff" textLength="160" lengthAdjust="spacingAndGlyphs">${name}</text>
    <text x="100" y="166" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="700" font-size="14" letter-spacing="5" fill="rgba(255,255,255,.85)">RADIO</text>
  </svg>`;
}

// ---------------------------------------------------------------------------
// Radio view — the GTA-style selector
// ---------------------------------------------------------------------------

function renderRadioView() {
  const stations = state.stations;
  if (!stations.length) {
    return `<section class="view radio-view"><div class="radio-empty"><h2>No stations yet</h2><p>Add a station in the Transitions tab to start broadcasting.</p><button class="btn btn--primary" data-action="new-station" type="button">${icon('plus')}New station</button></div></section>`;
  }
  if (!getStation(ui.activeStationId)) ui.activeStationId = stations[0].id;

  const tiles = stations.map((st) => `<button class="tile" data-tile="${st.id}" type="button" aria-label="${esc(st.name)}">${stationLogoHTML(st)}<span class="tile__eq"><i></i><i></i><i></i></span></button>`).join('');
  const ticks = stations.map((st) => `<button type="button" data-tick="${st.id}" aria-label="Switch to ${esc(st.name)}"></button>`).join('');

  return `<section class="view radio-view">
    <div class="wheel-wrap">
      <div class="wheel" id="wheel">${tiles}</div>
      <div class="wheel-hints">
        <button class="keycap" data-action="station-prev" type="button" aria-label="Previous station">L1</button>
        <div class="ticks" id="ticks">${ticks}</div>
        <button class="keycap" data-action="station-next" type="button" aria-label="Next station">R1</button>
      </div>
      <div class="now">
        <div class="now__station" id="nowStation">—</div>
        <div class="now__song" id="nowSong">—</div>
        <div class="now__artist" id="nowArtist">—</div>
      </div>
      <div class="transport">
        <button class="tbtn" data-action="song-prev" type="button" aria-label="Previous song" title="Previous song">${icon('prev')}</button>
        <button class="tbtn tbtn--play" id="radioPlay" data-action="radio-play" type="button" aria-label="Play" title="Play / pause">${icon('play')}</button>
        <button class="tbtn" data-action="song-next" type="button" aria-label="Next song" title="Next song">${icon('next')}</button>
        <div class="radio-progress" id="radioProgress" role="slider" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="radio-progress__fill" id="radioProgressFill"></div></div>
      </div>
    </div>
  </section>`;
}

function tileMetrics() {
  const narrow = window.innerWidth <= 760;
  return narrow
    ? { x1: 116, x2: 205, s1: 0.84, s2: 0.62, s3: 0.46 }
    : { x1: 150, x2: 268, s1: 0.84, s2: 0.62, s3: 0.46 };
}

function positionTiles() {
  const wheel = $('#wheel');
  if (!wheel) return;
  const stations = state.stations;
  const activeIdx = Math.max(0, stations.findIndex((s) => s.id === ui.activeStationId));
  const m = tileMetrics();
  const d = player.getDisplay();
  $$('.tile', wheel).forEach((el, i) => {
    const off = i - activeIdx;
    const abs = Math.abs(off);
    const sign = off < 0 ? -1 : 1;
    const x = abs === 0 ? 0 : abs === 1 ? sign * m.x1 : abs === 2 ? sign * m.x2 : sign * (m.x2 + 92 * (abs - 2));
    const s = abs === 0 ? 1.12 : abs === 1 ? m.s1 : abs === 2 ? m.s2 : m.s3;
    const o = abs === 0 ? 1 : abs === 1 ? 0.6 : abs === 2 ? 0.3 : 0;
    el.style.setProperty('--x', `${x}px`);
    el.style.setProperty('--s', String(s));
    el.style.setProperty('--o', String(o));
    el.style.zIndex = String(10 - abs);
    el.style.pointerEvents = abs > 2 ? 'none' : 'auto';
    el.classList.toggle('is-active', off === 0);
    el.classList.toggle('is-playing', off === 0 && d.playing && d.station?.id === stations[i].id);
    el.setAttribute('aria-pressed', off === 0 ? 'true' : 'false');
    el.tabIndex = off === 0 ? 0 : -1;
  });
  $$('#ticks button').forEach((btn, i) => btn.classList.toggle('is-on', i === activeIdx));
}

function updateNowPlaying() {
  if (ui.view !== 'radio') return;
  const stationEl = $('#nowStation');
  if (!stationEl) return;
  const st = activeStation();
  if (!st) return;

  const d = player.getDisplay();
  const onThis = d.station?.id === st.id && d.status !== 'idle';
  let song = 'NO SONG YET';
  let artist = 'ADD MUSIC IN THE LIBRARY TAB';
  let isLink = false;

  if (onThis) {
    if (d.inLink) {
      song = d.transition?.name || 'DJ LINK';
      artist = `UP NEXT · ${d.upNext?.title || 'NEXT SONG'}`;
      isLink = true;
    } else if (d.track) {
      song = d.track.title;
      artist = d.track.artist || 'UNKNOWN ARTIST';
    }
  } else {
    const t = getTrack(st.trackIds[0]);
    if (t) { song = t.title; artist = t.artist || 'UNKNOWN ARTIST'; }
  }

  $('#nowStation').textContent = st.name;
  $('#nowSong').textContent = song;
  const artistEl = $('#nowArtist');
  artistEl.textContent = artist;
  artistEl.classList.toggle('is-link', isLink);

  const playing = onThis && d.playing;
  const playBtn = $('#radioPlay');
  if (playBtn) {
    playBtn.innerHTML = icon(playing ? 'pause' : 'play');
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }
  const pct = onThis && d.duration > 0 ? clamp(d.currentTime / d.duration, 0, 1) * 100 : 0;
  const fill = $('#radioProgressFill');
  if (fill) fill.style.width = `${pct}%`;
  const prog = $('#radioProgress');
  if (prog) prog.setAttribute('aria-valuenow', String(Math.round(pct)));

  const wheel = $('#wheel');
  if (wheel) {
    $$('.tile', wheel).forEach((el) => {
      el.classList.toggle('is-playing', d.playing && d.station?.id === el.dataset.tile);
    });
  }
  document.title = playing
    ? `${d.inLink ? (d.transition?.name || 'DJ link') : (d.track?.title || 'Radio')} · ${st.name}`
    : 'Airwave Radio — DMENACE & DKIDS';
}

async function selectStation(id, { autoplay = true } = {}) {
  if (!getStation(id) || id === ui.activeStationId) return;
  const wasPlaying = player.playing;
  ui.activeStationId = id;
  ui.transStationId = id;
  state.settings.selectedStationId = id;
  saveState();
  positionTiles();
  updateNowPlaying();
  if (wasPlaying && autoplay) {
    await player.playStation(id, 0);
  } else if (player.stationId && player.stationId !== id) {
    player.stop();
  }
  updateNowPlaying();
}

function stepStation(dir) {
  const stations = state.stations;
  if (stations.length < 2) return;
  const idx = Math.max(0, stations.findIndex((s) => s.id === ui.activeStationId));
  const next = (idx + dir + stations.length) % stations.length;
  selectStation(stations[next].id);
}

async function toggleRadioPlay() {
  const st = activeStation();
  if (!st) return;
  if (!st.trackIds.length) {
    toast('No songs on this station yet. Add some in the Library or Song Maker tab.', 'info');
    return;
  }
  if (player.stationId === st.id && player.status !== 'idle') {
    await player.toggle();
  } else {
    await player.playStation(st.id, 0);
  }
}

async function nextSong() {
  const st = activeStation();
  if (!st) return;
  if (player.stationId === st.id && player.status !== 'idle') await player.next();
  else await player.playStation(st.id, 0);
}

async function prevSong() {
  const st = activeStation();
  if (!st) return;
  if (player.stationId === st.id && player.status !== 'idle') await player.prev();
  else await player.playStation(st.id, 0);
}

player.onUpdate = () => updateNowPlaying();
player.onTrackChange = () => {
  if (ui.view === 'radio') {
    positionTiles();
    updateNowPlaying();
  } else if (ui.view === 'transitions') {
    // keep preview/effective state fresh
  }
};
player.onError = (msg) => toast(msg, 'error');
player.onBeforePlay = () => {
  if (songMaker.playing) songMaker.stop();
  stopPreview();
};
songMaker.onBeforePlay = () => {
  if (player.playing) player.pause();
  stopPreview();
};
songMaker.onError = (msg) => toast(msg, 'error');

// ---------------------------------------------------------------------------
// Transitions view
// ---------------------------------------------------------------------------

function effectiveMode(st, trackId) {
  return modeAfter(st, trackId);
}

function renderTransitionsView() {
  const st = transStation();
  const recording = recorder?.state === 'recording';
  const tabs = state.stations.map((s) => `<button class="tab ${s.id === st?.id ? 'is-active' : ''}" data-tab-station="${s.id}" type="button">${esc(s.name)}</button>`).join('');

  let handovers = '';
  if (st) {
    const tracks = st.trackIds.map(getTrack).filter(Boolean);
    const defaultTr = st.defaultTransitionId ? getTransition(st.defaultTransitionId) : null;
    const defaultLabel = defaultTr ? `Station default — ${defaultTr.name}` : 'Station default — no link';
    const rows = tracks.map((track) => {
      const hasExplicit = Object.prototype.hasOwnProperty.call(st.transitions, track.id);
      const val = hasExplicit ? (st.transitions[track.id] || '') : '__default__';
      const modeVal = st.transitionModes?.[track.id] || 'default';
      const trId = transitionAfter(st, track.id);
      const tr = trId ? getTransition(trId) : null;
      const options = `<option value="__default__" ${val === '__default__' ? 'selected' : ''}>${esc(defaultLabel)}</option>
        <option value="" ${val === '' ? 'selected' : ''}>No transition — next song</option>
        ${state.transitions.map((t) => `<option value="${t.id}" ${val === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}`;
      return `<div class="handover-row" data-handover-track="${track.id}">
        <div class="handover-row__song"><strong>${esc(track.title)}</strong><small>${esc(track.artist)} · ${fmtTime(track.duration)}</small></div>
        <select class="sel handover-select" aria-label="Transition after ${esc(track.title)}">${options}</select>
        <select class="sel sel--mode handover-mode" aria-label="Handover style after ${esc(track.title)}">
          <option value="default" ${modeVal === 'default' ? 'selected' : ''}>Station setting</option>
          <option value="overlay" ${modeVal === 'overlay' ? 'selected' : ''}>Overlay</option>
          <option value="between" ${modeVal === 'between' ? 'selected' : ''}>Between songs</option>
        </select>
        <button class="preview-btn ${previewId === trId && tr ? 'is-playing' : ''}" data-action="preview-transition" data-id="${trId || ''}" type="button" ${tr ? '' : 'disabled'} aria-label="Preview transition after ${esc(track.title)}" title="Preview">${icon('play')}</button>
        <label class="btn btn--ghost btn--sm" title="Upload a custom link for this song">${icon('upload')}<span>Custom</span><input type="file" class="song-upload-input" data-track="${track.id}" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.flac,.opus,.weba" hidden></label>
      </div>`;
    }).join('');
    handovers = tracks.length ? `<div class="handover-list">${rows}</div>` : `<div class="empty-state"><div class="empty-state__icon">${icon('music')}</div><h3>No songs on ${esc(st.name)}</h3><p>Add songs in the Library tab first, then choose a handover for each one here.</p></div>`;
  }

  const transRows = state.transitions.map((tr) => `<div class="trans-row ${previewId === tr.id ? 'is-previewing' : ''}" data-trans-row="${tr.id}">
      <span class="wave-icon">${icon('wave')}</span>
      <div class="trans-row__info"><strong>${esc(tr.name)}</strong><small>${fmtTime(tr.duration)} · used after ${countUses(tr.id)} song${countUses(tr.id) === 1 ? '' : 's'}</small></div>
      <button class="preview-btn ${previewId === tr.id && previewAudio && !previewAudio.paused ? 'is-playing' : ''}" data-action="preview-transition" data-id="${tr.id}" type="button" aria-label="Preview ${esc(tr.name)}">${icon('play')}</button>
      <div class="trans-row__actions">
        <button class="icon-btn icon-btn--sm" data-action="rename-transition" data-id="${tr.id}" type="button" aria-label="Rename ${esc(tr.name)}" title="Rename">${icon('edit')}</button>
        <button class="icon-btn icon-btn--sm icon-btn--danger" data-action="delete-transition" data-id="${tr.id}" type="button" aria-label="Delete ${esc(tr.name)}" title="Delete">${icon('trash')}</button>
      </div>
    </div>`).join('');

  return `<section class="view page">
    <header class="page-head">
      <div><p class="eyebrow">DJ links &amp; custom handovers</p><h1>Transitions</h1><p class="page-sub">Pick what plays after each song. Choose from your library, or upload / record a brand-new link for one exact song.</p></div>
      <div class="head-actions">
        <button class="btn btn--ghost" data-action="upload-transitions" type="button">${icon('upload')}Upload transitions</button>
        <button class="btn btn--primary" data-action="new-station" type="button">${icon('plus')}New station</button>
      </div>
    </header>

    ${state.stations.length > 1 ? `<div class="tabs">${tabs}</div>` : ''}
    ${handovers}

    <div class="section-head">
      <div><p class="eyebrow">Voice &amp; drops</p><h3>Transition library</h3></div>
      <span class="section-head__note">${state.transitions.length} link${state.transitions.length === 1 ? '' : 's'}</span>
    </div>

    <div class="recorder ${recording ? 'is-recording' : ''}" id="recorder">
      <div class="recorder__icon">${icon('mic')}</div>
      <div class="recorder__body">
        <strong>Record a custom DJ link</strong>
        <span id="recorderStatus">${esc(ui.recorderNote || 'Ready when you are — 6 to 12 seconds of voice works best.')}</span>
      </div>
      <div class="recorder__actions">
        <button class="btn btn--primary ${recording ? 'is-recording' : ''}" id="recordBtn" data-action="record-toggle" type="button">${icon(recording ? 'stop' : 'mic')}<span>${recording ? 'Stop recording' : 'Start recording'}</span></button>
        <span class="rec-timer" id="recTimer">${fmtTime(ui.recElapsed)}</span>
      </div>
    </div>

    ${state.transitions.length ? `<div class="trans-list">${transRows}</div>` : `<div class="empty-state"><div class="empty-state__icon">${icon('wave')}</div><h3>No transitions yet</h3><p>Upload a voice clip or sound effect, or record one with your mic above.</p></div>`}

    <p class="fine-print">${icon('sparkles')}Overlay fades the song down while the link talks over the outro. Between songs lets the song finish, plays the link, then starts the next track.</p>
  </section>`;
}

function countUses(trId) {
  let n = 0;
  state.stations.forEach((st) => st.trackIds.forEach((tid) => { if (transitionAfter(st, tid) === trId) n++; }));
  return n;
}

// ---------------------------------------------------------------------------
// Library view
// ---------------------------------------------------------------------------

function libRowHTML(t) {
  const stations = stationsContaining(t.id);
  const playing = player.singleTrackId === t.id && player.playing;
  return `<div class="lib-row" data-lib-track="${t.id}">
    <button class="preview-btn ${playing ? 'is-playing' : ''}" data-action="play-library" data-id="${t.id}" type="button" aria-label="Play ${esc(t.title)}">${icon(playing ? 'pause' : 'play')}</button>
    <div class="lib-row__info"><strong>${esc(t.title)}</strong><small>${esc(t.artist)}${t.genre ? ` · ${esc(t.genre)}` : ''} · ${fmtTime(t.duration)}</small></div>
    <div class="lib-row__chips">${stations.length ? stations.map((s) => {
      const th = THEMES[s.theme] || THEMES.ember;
      return `<span class="chip" style="--c:${th.a}"><i></i>${esc(s.name)}</span>`;
    }).join('') : '<span class="chip">Not in a station</span>'}</div>
    <div class="lib-row__actions">
      <button class="icon-btn icon-btn--sm" data-action="add-to-stations" data-id="${t.id}" type="button" aria-label="Add ${esc(t.title)} to a station" title="Add to station">${icon('plus')}</button>
      <button class="icon-btn icon-btn--sm" data-action="edit-track" data-id="${t.id}" type="button" aria-label="Edit ${esc(t.title)}" title="Edit details">${icon('edit')}</button>
      <button class="icon-btn icon-btn--sm icon-btn--danger" data-action="delete-track" data-id="${t.id}" type="button" aria-label="Delete ${esc(t.title)}" title="Delete">${icon('trash')}</button>
    </div>
  </div>`;
}

function libraryListHTML() {
  if (!state.tracks.length) {
    return `<div class="empty-state"><div class="empty-state__icon">${icon('music')}</div><h3>Your library is empty</h3><p>Upload songs from your device, or make one in the Song Maker tab.</p><div class="empty-actions"><button class="btn btn--primary" data-action="upload-tracks" type="button">${icon('upload')}Upload songs</button></div></div>`;
  }
  const q = ui.librarySearch.trim().toLowerCase();
  const list = state.tracks.filter((t) => {
    if (!q) return true;
    return [t.title, t.artist, t.genre, ...stationsContaining(t.id).map((s) => s.name)].join(' ').toLowerCase().includes(q);
  });
  if (!list.length) return `<div class="empty-state"><div class="empty-state__icon">${icon('search')}</div><h3>No matches</h3><p>Nothing matches “${esc(ui.librarySearch)}”. Try another title or artist.</p></div>`;
  return `<div class="lib-list">${list.map(libRowHTML).join('')}</div>`;
}

function renderLibraryView() {
  return `<section class="view page">
    <header class="page-head">
      <div><p class="eyebrow">Your sound</p><h1>Library</h1><p class="page-sub">Every song you upload or make lives here. Add them to DMENACE or DKIDS, then set their handovers in the Transitions tab.</p></div>
      <div class="head-actions"><button class="btn btn--primary" data-action="upload-tracks" type="button">${icon('upload')}Upload songs</button></div>
    </header>
    <div class="lib-toolbar">
      <label class="search">${icon('search')}<input id="librarySearch" type="search" placeholder="Search songs, artists or stations…" value="${esc(ui.librarySearch)}" autocomplete="off"></label>
      <div class="lib-stats"><strong>${state.tracks.length}</strong> track${state.tracks.length === 1 ? '' : 's'} in your library</div>
    </div>
    <div id="libraryList">${libraryListHTML()}</div>
    <p class="fine-print">${icon('clock')}Uploaded audio is stored privately in this browser. Built-in demo tracks ship with the site so it works straight away.</p>
  </section>`;
}

// ---------------------------------------------------------------------------
// Song Maker view
// ---------------------------------------------------------------------------

function renderMakerView() {
  const m = songMaker.getMeta();
  const stepHeads = Array.from({ length: 16 }, (_, i) => `<div class="step-head ${i % 4 === 0 ? 'is-beat' : ''}">${i + 1}</div>`).join('');
  const rowsHTML = ROWS.map((row) => `
    <div class="maker-row">
      <div class="maker-row__label"><span class="dot" style="--dot:${row.color}"></span><span>${row.label}</span></div>
      <div class="maker-row__steps">${Array.from({ length: 16 }, (_, i) => `<button class="step ${i % 4 === 0 ? 'is-beat' : ''}" data-row="${row.id}" data-step="${i}" type="button" aria-label="${row.label} step ${i + 1}" aria-pressed="false"><span class="step__note"></span></button>`).join('')}</div>
    </div>`).join('');
  const presetOptions = Object.entries(PRESETS).map(([key, p]) => `<option value="${key}">${esc(p.label)}</option>`).join('') + '<option value="custom">Custom mix</option>';
  const rootOptions = ROOTS.map((r, i) => `<option value="${i}">${r}</option>`).join('');
  const scaleOptions = Object.entries(SCALES).map(([key, s]) => `<option value="${key}">${esc(s.label)}</option>`).join('');
  const stationOptions = state.stations.map((st) => `<option value="${st.id}" ${st.id === ui.activeStationId ? 'selected' : ''}>${esc(st.name)}</option>`).join('');

  return `<section class="view page view--maker">
    <header class="page-head">
      <div><p class="eyebrow">Built-in studio</p><h1>Song Maker</h1><p class="page-sub">Tap out a beat, shape a bassline and melody, then save it straight to your library or station as a real playable track.</p></div>
      <div class="head-actions">
        <button class="btn btn--ghost" id="makerRandom" type="button">${icon('sparkles')}Surprise me</button>
        <button class="btn btn--ghost" id="makerClear" type="button">${icon('trash')}Clear</button>
      </div>
    </header>
    <div class="maker-layout">
      <div class="panel maker-main">
        <div class="maker-top">
          <label class="field field--title"><span>Track name</span><input id="makerTitle" maxlength="80" value="${esc(m.title)}" placeholder="Name your track" autocomplete="off"></label>
          <label class="field"><span>Vibe preset</span><select id="makerPreset">${presetOptions}</select></label>
          <div class="bpm-control">
            <div class="bpm-control__head"><span>Tempo</span><strong id="makerBpmLabel">${m.bpm} BPM</strong></div>
            <input id="makerBpm" type="range" min="60" max="180" step="1" value="${m.bpm}" aria-label="Tempo in beats per minute">
          </div>
        </div>
        <div class="maker-toolbar">
          <label class="mini-field"><span>Root</span><select id="makerRoot">${rootOptions}</select></label>
          <label class="mini-field"><span>Scale</span><select id="makerScale">${scaleOptions}</select></label>
          <label class="mini-field"><span>Length</span><select id="makerBars"><option value="4">4 bars</option><option value="8">8 bars</option><option value="16">16 bars</option></select></label>
          <div class="maker-toolbar__spacer"></div>
          <div class="maker-transport">
            <span class="maker-duration">${icon('clock')}<span id="makerDuration">${songMaker.getDuration().toFixed(1)} sec</span></span>
            <button class="btn btn--ghost btn--sm" id="makerStop" type="button" disabled>${icon('stop')}Stop</button>
            <button class="btn btn--primary btn--sm" id="makerPlay" type="button">${icon('play')}<span>Play loop</span></button>
          </div>
        </div>
        <div class="maker-grid-wrap">
          <div class="maker-grid" id="makerGrid">
            <div class="maker-row maker-row--heads"><div class="maker-row__label">Steps</div><div class="maker-row__steps">${stepHeads}</div></div>
            ${rowsHTML}
          </div>
        </div>
        <p class="maker-hint">${icon('sparkles')}Tap any step to toggle it. Bass and lead follow the root and scale above, so every pattern stays in key. On a phone, swipe the grid sideways for all 16 steps.</p>
      </div>
      <aside class="maker-side">
        <div class="panel maker-save">
          <p class="eyebrow">Save it</p>
          <h3>From loop to radio</h3>
          <p>We'll render your loop as an audio track, add it to your library, and drop it into a station if you pick one.</p>
          <label class="field"><span>Artist name</span><input id="makerArtist" maxlength="60" value="${esc(state.brand?.name || 'Airwave')}" autocomplete="off"></label>
          <label class="field"><span>Add to station</span><select id="makerStation"><option value="">Just save to library</option>${stationOptions}</select></label>
          <button class="btn btn--primary btn--block" id="makerSave" type="button">${icon('plus')}Save to library</button>
          <button class="btn btn--ghost btn--block" id="makerExport" type="button">${icon('download')}Export WAV</button>
          <p class="maker-fine">Renders ${m.bars} bars at ${m.bpm} BPM as a 16-bit WAV.</p>
        </div>
      </aside>
    </div>
  </section>`;
}

// ---------------------------------------------------------------------------
// Render dispatcher
// ---------------------------------------------------------------------------

function renderView() {
  if (songMaker.els) songMaker.detach();
  const hint = $('#cornerHint');
  if (hint) hint.classList.toggle('is-hidden', ui.view !== 'radio');
  $$('.modes__item').forEach((b) => b.classList.toggle('is-active', b.dataset.view === ui.view));
  $$('.modes__line i').forEach((dot, i) => dot.classList.toggle('is-on', i === VIEWS.indexOf(ui.view)));

  if (ui.view === 'radio') {
    viewRoot.innerHTML = renderRadioView();
    positionTiles();
    updateNowPlaying();
  } else if (ui.view === 'transitions') {
    viewRoot.innerHTML = renderTransitionsView();
  } else if (ui.view === 'library') {
    viewRoot.innerHTML = renderLibraryView();
  } else if (ui.view === 'maker') {
    viewRoot.innerHTML = renderMakerView();
    songMaker.attach(viewRoot, { onSave: handleMakerSave, onExport: handleMakerExport });
  }
}

function setView(view) {
  if (!VIEWS.includes(view)) view = 'radio';
  if (view === ui.view) return;
  if (ui.view === 'transitions' && recorder && recorder.state === 'recording') {
    try { recorder.stop(); } catch (_) { /* ignore */ }
  }
  stopPreview();
  if (songMaker.els) songMaker.detach();
  ui.view = view;
  if (view === 'transitions') ui.transStationId = ui.activeStationId;
  renderView();
  window.scrollTo({ top: 0 });
}

// ---------------------------------------------------------------------------
// Preview + voice recorder
// ---------------------------------------------------------------------------

function updatePreviewButtons() {
  $$('[data-action="preview-transition"]').forEach((btn) => {
    if (!btn.dataset.id) return;
    const active = previewId === btn.dataset.id && previewAudio && !previewAudio.paused;
    btn.innerHTML = icon(active ? 'pause' : 'play');
    btn.classList.toggle('is-playing', !!active);
  });
  $$('[data-trans-row]').forEach((row) => row.classList.toggle('is-previewing', row.dataset.transRow === previewId));
}

function stopPreview() {
  if (previewAudio) {
    previewAudio.onended = null;
    previewAudio.onerror = null;
    previewAudio.pause();
    previewAudio = null;
  }
  if (previewId !== null) {
    previewId = null;
    updatePreviewButtons();
  }
}

async function previewTransition(id) {
  if (!id) return;
  if (previewId === id && previewAudio && !previewAudio.paused) {
    stopPreview();
    return;
  }
  stopPreview();
  const tr = getTransition(id);
  if (!tr) return;
  if (player.playing) player.pause();
  if (songMaker.playing) songMaker.stop();
  try {
    const url = await resolveSrc(tr.src);
    previewAudio = new Audio(url);
    previewAudio.volume = clamp(player.baseVolume, 0, 1);
    previewId = id;
    previewAudio.onended = () => { previewId = null; previewAudio = null; updatePreviewButtons(); };
    previewAudio.onerror = () => { toast('Could not preview this transition.', 'error'); stopPreview(); };
    await previewAudio.play();
    updatePreviewButtons();
  } catch (err) {
    console.warn(err);
    previewId = null;
    previewAudio = null;
    updatePreviewButtons();
    toast(err?.message || 'Could not preview this transition.', 'error');
  }
}

function cleanupRecStream() {
  if (recStream) {
    recStream.getTracks().forEach((t) => t.stop());
    recStream = null;
  }
  if (recTimer) {
    clearInterval(recTimer);
    recTimer = null;
  }
}

function updateRecorderUI() {
  const active = recorder?.state === 'recording';
  const btn = $('#recordBtn');
  if (btn) {
    btn.classList.toggle('is-recording', active);
    btn.innerHTML = active ? `${icon('stop')}<span>Stop recording</span>` : `${icon('mic')}<span>Start recording</span>`;
  }
  const status = $('#recorderStatus');
  if (status) status.textContent = active ? 'Recording… talk naturally, then hit stop.' : (ui.recorderNote || 'Ready when you are — 6 to 12 seconds of voice works best.');
  const timer = $('#recTimer');
  if (timer) timer.textContent = fmtTime(ui.recElapsed);
  const card = $('#recorder');
  if (card) card.classList.toggle('is-recording', active);
}

async function toggleRecording() {
  if (recorder && recorder.state === 'recording') {
    try { recorder.stop(); } catch (_) { /* ignore */ }
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    toast('Voice recording is not supported in this browser. Upload an audio file instead.', 'error');
    return;
  }
  stopPreview();
  if (player.playing) player.pause();
  if (songMaker.playing) songMaker.stop();
  try {
    recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recChunks = [];
    recDiscard = false;
    const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const mimeType = preferred.find((m) => {
      try { return MediaRecorder.isTypeSupported(m); } catch (_) { return false; }
    });
    recorder = mimeType ? new MediaRecorder(recStream, { mimeType }) : new MediaRecorder(recStream);
    recorder.addEventListener('dataavailable', (e) => {
      if (e.data && e.data.size) recChunks.push(e.data);
    });
    recorder.addEventListener('stop', handleRecordingStop);
    recorder.start();
    recStart = Date.now();
    ui.recElapsed = 0;
    ui.recorderNote = '';
    recTimer = setInterval(() => {
      ui.recElapsed = (Date.now() - recStart) / 1000;
      const el = $('#recTimer');
      if (el) el.textContent = fmtTime(ui.recElapsed);
    }, 200);
    updateRecorderUI();
  } catch (err) {
    console.warn(err);
    cleanupRecStream();
    recorder = null;
    toast('Microphone access was blocked. Allow mic access in your browser, or upload an audio file instead.', 'error');
  }
}

async function handleRecordingStop() {
  const mimeType = recorder?.mimeType || 'audio/webm';
  const blob = recChunks.length ? new Blob(recChunks, { type: mimeType }) : null;
  const elapsed = (Date.now() - recStart) / 1000;
  cleanupRecStream();
  recorder = null;
  ui.recElapsed = 0;

  if (recDiscard) {
    recDiscard = false;
    recChunks = [];
    updateRecorderUI();
    return;
  }
  if (!blob || blob.size < 1200 || elapsed < 0.4) {
    recChunks = [];
    ui.recorderNote = 'That recording was too short — give it another go.';
    updateRecorderUI();
    return;
  }
  try {
    const id = uid('ts');
    const key = `trans:${id}`;
    await putAudio(key, blob);
    const url = URL.createObjectURL(blob);
    let duration = 0;
    try { duration = await readDuration(url); } catch (_) { /* use elapsed */ }
    URL.revokeObjectURL(url);
    if (!duration) duration = Math.max(1, elapsed);
    const n = state.transitions.filter((t) => t.name.startsWith('Recorded link')).length + 1;
    state.transitions.push({ id, name: `Recorded link ${n}`, duration, src: { kind: 'idb', key }, createdAt: Date.now() });
    saveState();
    recChunks = [];
    ui.recorderNote = `Saved as “Recorded link ${n}”. Choose it after any song above.`;
    if (ui.view === 'transitions') renderView();
    else updateRecorderUI();
    toast('Voice link saved. Assign it after any song in Transitions.', 'success');
  } catch (err) {
    console.error(err);
    recChunks = [];
    ui.recorderNote = 'The recording could not be saved.';
    updateRecorderUI();
    toast(`Could not save the recording: ${err.message}`, 'error');
  }
}

// ---------------------------------------------------------------------------
// Song Maker save / export
// ---------------------------------------------------------------------------

async function handleMakerSave() {
  const titleEl = $('#makerTitle');
  const artistEl = $('#makerArtist');
  const stationEl = $('#makerStation');
  const btn = $('#makerSave');
  const title = (titleEl?.value || '').trim() || 'Untitled track';
  const artist = (artistEl?.value || '').trim() || state.brand?.name || 'Airwave';
  const stationId = stationEl?.value || '';
  if (btn?.disabled) return;
  const original = btn?.innerHTML || '';
  if (btn) { btn.disabled = true; btn.innerHTML = `${icon('wave')}Rendering audio…`; }
  try {
    const blob = await songMaker.renderWav();
    const id = uid('tr');
    const key = `track:${id}`;
    await putAudio(key, blob);
    const track = {
      id, title, artist, genre: 'Original', duration: songMaker.getDuration(),
      src: { kind: 'idb', key }, cover: hashString(id + title) % COVER_PALETTES.length, createdAt: Date.now(),
    };
    state.tracks.push(track);
    if (stationId && getStation(stationId)) addTrackToStation(stationId, id);
    saveState();
    songMaker.stop();
    renderView();
    toast(stationId ? `Saved “${title}” and added it to ${getStation(stationId).name}.` : `Saved “${title}” to your library.`, 'success');
  } catch (err) {
    console.error(err);
    toast(`Could not save the track: ${err.message}`, 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = original; }
  }
}

async function handleMakerExport() {
  const title = ($('#makerTitle')?.value || '').trim() || 'airwave-track';
  const btn = $('#makerExport');
  if (btn?.disabled) return;
  const original = btn?.innerHTML || '';
  if (btn) { btn.disabled = true; btn.innerHTML = `${icon('wave')}Rendering WAV…`; }
  try {
    const blob = await songMaker.renderWav();
    downloadBlob(blob, `${slugify(title)}.wav`);
    toast('WAV exported. Check your downloads.', 'success');
  } catch (err) {
    console.error(err);
    toast(`Could not export the WAV: ${err.message}`, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = original; }
  }
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------

function showModal(html, { onClose = null } = {}) {
  modalOnClose = onClose;
  modalRoot.innerHTML = `<div class="modal-backdrop" data-close></div><div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  modalRoot.classList.add('is-open');
  modalRoot.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => {
    const m = modalRoot.querySelector('.modal');
    if (m) m.classList.add('is-in');
    const focusable = modalRoot.querySelector('.modal input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]):not([type="file"]), .modal select, .modal button:not([data-close])');
    if (focusable) focusable.focus({ preventScroll: true });
  });
}

function closeModal() {
  if (!modalRoot.classList.contains('is-open')) return;
  const cb = modalOnClose;
  modalOnClose = null;
  modalRoot.classList.remove('is-open');
  modalRoot.setAttribute('aria-hidden', 'true');
  modalRoot.innerHTML = '';
  document.body.classList.remove('modal-open');
  if (cb) cb();
}

function confirmDialog({ title, message, confirmLabel = 'Delete' }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(value);
    };
    showModal(`
      <div class="modal-head">
        <div><p class="eyebrow">Please confirm</p><h3>${esc(title)}</h3></div>
        <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
      </div>
      <div class="modal-body"><p class="confirm-text">${esc(message)}</p></div>
      <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--danger" id="confirmOk" type="button">${esc(confirmLabel)}</button></div></div>
    `, { onClose: () => { if (!settled) { settled = true; resolve(false); } } });
    $('#confirmOk')?.addEventListener('click', () => finish(true));
  });
}

function openStationModal() {
  const themeSwatches = Object.entries(THEMES).map(([key, t]) => `<label class="checkline"><input type="radio" name="stationTheme" value="${key}" ${key === 'neon' ? 'checked' : ''}><span class="chip" style="--c:${t.a}"><i></i>${esc(t.label)}</span></label>`).join('');
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">New frequency</p><h3>Create a station</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <form id="stationForm">
      <div class="modal-body">
        <label class="field"><span>Station name</span><input id="stName" maxlength="24" required placeholder="e.g. NIGHT SHIFT" autocomplete="off"></label>
        <label class="field"><span>Tagline</span><input id="stDesc" maxlength="90" placeholder="One line about the vibe" autocomplete="off"></label>
        <div class="field"><span>Colour</span><div class="form-grid">${themeSwatches}</div></div>
        <label class="checkline"><input type="checkbox" id="stLoop" checked><span><strong>Loop station</strong><small>wrap back to the first song</small></span></label>
      </div>
      <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--primary" type="submit">Create station</button></div></div>
    </form>
  `);
  modalRoot.querySelector('#stationForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = modalRoot.querySelector('#stName').value.trim().toUpperCase();
    if (!name) { modalRoot.querySelector('#stName').focus(); return; }
    const newSt = {
      id: uid('st'), name,
      description: modalRoot.querySelector('#stDesc').value.trim(),
      theme: modalRoot.querySelector('input[name="stationTheme"]:checked')?.value || 'neon',
      defaultTransitionId: null, transitionMode: 'overlay', loop: modalRoot.querySelector('#stLoop').checked,
      trackIds: [], transitions: {}, transitionModes: {},
    };
    state.stations.push(newSt);
    ui.activeStationId = newSt.id;
    ui.transStationId = newSt.id;
    state.settings.selectedStationId = newSt.id;
    saveState();
    closeModal();
    renderView();
    toast(`“${name}” is on the air. Add songs from the Library tab.`, 'success');
  });
}

function openAddToStationsModal(trackId) {
  const t = getTrack(trackId);
  if (!t) return;
  const rows = state.stations.map((st) => `<label class="checkline"><input type="checkbox" value="${st.id}" ${st.trackIds.includes(trackId) ? 'checked' : ''}><span><strong>${esc(st.name)}</strong><small>${st.trackIds.length} song${st.trackIds.length === 1 ? '' : 's'}</small></span></label>`).join('');
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">${esc(t.title)}</p><h3>Add to stations</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <form id="addForm">
      <div class="modal-body"><div class="form-grid">${rows}</div></div>
      <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--primary" type="submit">Save</button></div></div>
    </form>
  `);
  modalRoot.querySelector('#addForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.stations.forEach((st) => {
      const box = modalRoot.querySelector(`input[type="checkbox"][value="${st.id}"]`);
      if (!box) return;
      if (box.checked && !st.trackIds.includes(trackId)) st.trackIds.push(trackId);
      if (!box.checked && st.trackIds.includes(trackId)) removeTrackFromStation(st.id, trackId);
    });
    saveState();
    closeModal();
    renderView();
    toast('Station lineup updated.', 'success');
  });
}

function openTrackModal(id) {
  const t = getTrack(id);
  if (!t) return;
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">Track details</p><h3>Edit song</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <form id="trackForm">
      <div class="modal-body">
        <label class="field"><span>Title</span><input id="trTitle" maxlength="80" required value="${esc(t.title)}" autocomplete="off"></label>
        <label class="field"><span>Artist</span><input id="trArtist" maxlength="60" value="${esc(t.artist)}" autocomplete="off"></label>
        <label class="field"><span>Genre</span><input id="trGenre" maxlength="30" value="${esc(t.genre || '')}" autocomplete="off"></label>
      </div>
      <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--primary" type="submit">Save changes</button></div></div>
    </form>
  `);
  modalRoot.querySelector('#trackForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = modalRoot.querySelector('#trTitle').value.trim();
    if (!title) return;
    t.title = title;
    t.artist = modalRoot.querySelector('#trArtist').value.trim() || 'Unknown artist';
    t.genre = modalRoot.querySelector('#trGenre').value.trim() || 'Track';
    saveState();
    closeModal();
    renderView();
    toast('Track details updated.', 'success');
  });
}

function openRenameTransitionModal(id) {
  const tr = getTransition(id);
  if (!tr) return;
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">Transition</p><h3>Rename transition</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <form id="renameForm">
      <div class="modal-body"><label class="field"><span>Name</span><input id="tsName" maxlength="70" required value="${esc(tr.name)}" autocomplete="off"></label></div>
      <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--primary" type="submit">Save name</button></div></div>
    </form>
  `);
  modalRoot.querySelector('#renameForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = modalRoot.querySelector('#tsName').value.trim();
    if (!name) return;
    tr.name = name;
    saveState();
    closeModal();
    renderView();
    toast('Transition renamed.', 'success');
  });
}

function openUploadModal({ kind = 'track' } = {}) {
  const isTrack = kind === 'track';
  const stationOptions = state.stations.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">Add audio</p><h3>${isTrack ? 'Upload songs' : 'Upload transitions'}</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <div class="modal-body">
      <label class="dropzone" id="dropzone">
        <input type="file" id="fileInput" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.flac,.opus,.weba,.webm,.aif,.aiff" multiple hidden>
        <span class="dropzone__icon">${icon('upload')}</span>
        <strong>Drop audio files here or click to browse</strong>
        <span>MP3, WAV, M4A, AAC, OGG, FLAC · multiple files welcome</span>
      </label>
      <div class="file-list" id="fileList"></div>
      ${isTrack ? `<label class="field"><span>Add to station</span><select id="uploadStation" class="sel"><option value="">Don't add to a station yet</option>${stationOptions}</select></label><p class="form-note">Titles come from filenames like <code>Artist - Song Title.mp3</code>. You can edit them in the Library.</p>` : `<p class="form-note">Give each file a clear name like <code>Intro into Neon Skyline.mp3</code>. You can rename it afterwards.</p>`}
    </div>
    <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--primary" id="uploadConfirm" type="button" disabled>${icon('upload')}Upload 0 ${isTrack ? 'songs' : 'transitions'}</button></div></div>
  `);
  const modal = modalRoot.querySelector('.modal');
  const fileInput = modal.querySelector('#fileInput');
  const dropzone = modal.querySelector('#dropzone');
  const fileList = modal.querySelector('#fileList');
  const confirmBtn = modal.querySelector('#uploadConfirm');
  let files = [];
  const syncBtn = () => {
    confirmBtn.disabled = files.length === 0;
    confirmBtn.innerHTML = `${icon('upload')}Upload ${files.length} ${isTrack ? 'song' : 'transition'}${files.length === 1 ? '' : 's'}`;
  };
  const setFiles = (list) => {
    const all = Array.from(list || []);
    const audio = all.filter(isAudioFile);
    const skipped = all.length - audio.length;
    files = audio;
    fileList.innerHTML = files.map((f) => `<div class="file-item"><span class="file-item__icon">${icon('music')}</span><span class="file-item__name">${esc(f.name)}</span><span class="file-item__size">${(f.size / 1048576).toFixed(1)} MB</span></div>`).join('') + (skipped ? `<div class="file-item file-item--skip">${icon('x')}<span class="file-item__name">${skipped} non-audio file${skipped === 1 ? '' : 's'} skipped</span></div>` : '');
    syncBtn();
  };
  fileInput.addEventListener('change', () => setFiles(fileInput.files));
  ['dragenter', 'dragover'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('is-drag'); }));
  ['dragleave', 'drop'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('is-drag'); }));
  dropzone.addEventListener('drop', (e) => setFiles(e.dataTransfer?.files));

  confirmBtn.addEventListener('click', async () => {
    if (!files.length || confirmBtn.disabled) return;
    confirmBtn.disabled = true;
    const stationIdChosen = isTrack ? (modal.querySelector('#uploadStation')?.value || '') : '';
    let done = 0; let failed = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      confirmBtn.innerHTML = `${icon('wave')}Uploading ${i + 1} of ${files.length}…`;
      try {
        const id = uid(isTrack ? 'tr' : 'ts');
        const key = `${isTrack ? 'track' : 'trans'}:${id}`;
        await putAudio(key, file);
        const url = URL.createObjectURL(file);
        let duration = 0;
        try {
          duration = await readDuration(url);
        } catch (_) {
          throw new Error('Unsupported or unreadable audio file');
        } finally {
          URL.revokeObjectURL(url);
        }
        if (isTrack) {
          const meta = titleFromFilename(file.name);
          state.tracks.push({
            id, title: meta.title, artist: meta.artist, genre: 'Uploaded', duration,
            src: { kind: 'idb', key }, cover: hashString(id + file.name) % COVER_PALETTES.length, createdAt: Date.now(),
          });
          if (stationIdChosen && getStation(stationIdChosen)) addTrackToStation(stationIdChosen, id);
        } else {
          state.transitions.push({ id, name: prettyFilename(file.name), duration, src: { kind: 'idb', key }, createdAt: Date.now() });
        }
        done++;
      } catch (err) {
        console.error('Upload failed for', file.name, err);
        failed++;
      }
    }
    saveState();
    closeModal();
    if (isTrack && stationIdChosen) { ui.activeStationId = stationIdChosen; ui.transStationId = stationIdChosen; state.settings.selectedStationId = stationIdChosen; }
    renderView();
    toast(`${done} ${isTrack ? 'song' : 'transition'}${done === 1 ? '' : 's'} added${failed ? `, ${failed} failed` : ''}.`, failed ? 'error' : 'success');
  });
}

// ---------------------------------------------------------------------------
// Event handling — view root
// ---------------------------------------------------------------------------

async function uploadSongTransition(trackId, file) {
  const st = transStation();
  const track = getTrack(trackId);
  if (!st || !track || !file) return;
  if (!isAudioFile(file)) { toast('That file is not audio. Pick an MP3, WAV, M4A, OGG or FLAC.', 'error'); return; }
  try {
    const id = uid('ts');
    const key = `trans:${id}`;
    await putAudio(key, file);
    const url = URL.createObjectURL(file);
    let duration = 0;
    try {
      duration = await readDuration(url);
    } catch (_) {
      throw new Error('Unsupported or unreadable audio file');
    } finally {
      URL.revokeObjectURL(url);
    }
    const name = prettyFilename(file.name);
    state.transitions.push({ id, name, duration, src: { kind: 'idb', key }, createdAt: Date.now() });
    const keepMode = st.transitionModes?.[trackId] || 'default';
    setSongTransition(st, trackId, id, keepMode);
    renderView();
    toast(`“${name}” added and set as the handover after “${track.title}”.`, 'success');
  } catch (err) {
    console.error(err);
    toast(`Could not add that audio: ${err.message}`, 'error');
  }
}

viewRoot.addEventListener('click', async (e) => {
  const tile = e.target.closest('[data-tile]');
  if (tile) {
    const id = tile.dataset.tile;
    if (id === ui.activeStationId) await toggleRadioPlay();
    else await selectStation(id);
    return;
  }
  const tick = e.target.closest('[data-tick]');
  if (tick) { await selectStation(tick.dataset.tick); return; }
  const tab = e.target.closest('[data-tab-station]');
  if (tab) { ui.transStationId = tab.dataset.tabStation; renderView(); return; }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  switch (action) {
    case 'station-prev': await stepStation(-1); break;
    case 'station-next': await stepStation(1); break;
    case 'radio-play': await toggleRadioPlay(); break;
    case 'song-next': await nextSong(); break;
    case 'song-prev': await prevSong(); break;
    case 'new-station': openStationModal(); break;
    case 'upload-transitions': openUploadModal({ kind: 'transition' }); break;
    case 'upload-tracks': openUploadModal({ kind: 'track' }); break;
    case 'preview-transition': await previewTransition(el.dataset.id); break;
    case 'record-toggle': await toggleRecording(); break;
    case 'rename-transition': openRenameTransitionModal(el.dataset.id); break;
    case 'delete-transition': {
      const tr = getTransition(el.dataset.id);
      if (!tr) break;
      const ok = await confirmDialog({ title: `Delete “${tr.name}”?`, message: 'It will be removed from every song that uses it. Songs are not affected.', confirmLabel: 'Delete transition' });
      if (!ok) break;
      if (previewId === tr.id) stopPreview();
      deleteTransition(tr.id);
      renderView();
      toast(`“${tr.name}” deleted.`, 'info');
      break;
    }
    case 'play-library': {
      const id = el.dataset.id;
      if (player.singleTrackId === id) await player.toggle();
      else await player.playSingle(id);
      renderView();
      break;
    }
    case 'add-to-stations': openAddToStationsModal(el.dataset.id); break;
    case 'edit-track': openTrackModal(el.dataset.id); break;
    case 'delete-track': {
      const t = getTrack(el.dataset.id);
      if (!t) break;
      const ok = await confirmDialog({ title: `Delete “${t.title}”?`, message: 'This removes the song from your library and every station. The audio stored in this browser is deleted too.', confirmLabel: 'Delete song' });
      if (!ok) break;
      if (player.singleTrackId === t.id || (player.stationId && player._currentTrack()?.id === t.id)) player.stop();
      deleteTrack(t.id);
      renderView();
      toast(`“${t.title}” deleted.`, 'info');
      break;
    }
    default: break;
  }
});

viewRoot.addEventListener('change', async (e) => {
  const sel = e.target.closest('.handover-select');
  if (sel) {
    const row = sel.closest('[data-handover-track]');
    const st = transStation();
    if (!row || !st) return;
    const trackId = row.dataset.handoverTrack;
    const keepMode = st.transitionModes?.[trackId] || 'default';
    setSongTransition(st, trackId, sel.value, keepMode);
    renderView();
    return;
  }
  const modeSel = e.target.closest('.handover-mode');
  if (modeSel) {
    const row = modeSel.closest('[data-handover-track]');
    const st = transStation();
    if (!row || !st) return;
    const trackId = row.dataset.handoverTrack;
    const transVal = row.querySelector('.handover-select')?.value ?? '__default__';
    setSongTransition(st, trackId, transVal, modeSel.value);
    renderView();
    return;
  }
  const fileInput = e.target.closest('.song-upload-input');
  if (fileInput) {
    const file = fileInput.files?.[0];
    if (file) await uploadSongTransition(fileInput.dataset.track, file);
  }
});

viewRoot.addEventListener('input', (e) => {
  if (e.target.id === 'librarySearch') {
    ui.librarySearch = e.target.value;
    const list = $('#libraryList');
    if (list) list.innerHTML = libraryListHTML();
  }
});

// Progress seek in radio view
viewRoot.addEventListener('click', (e) => {
  const prog = e.target.closest('#radioProgress');
  if (!prog) return;
  const d = player.getDisplay();
  if (d.status !== 'track' || d.station?.id !== ui.activeStationId) return;
  const rect = prog.getBoundingClientRect();
  player.seek(clamp((e.clientX - rect.left) / rect.width, 0, 1) * d.duration);
});

// Swipe left/right on the wheel to change station
let swipe = null;
viewRoot.addEventListener('pointerdown', (e) => {
  const wheel = e.target.closest('#wheel');
  if (!wheel) return;
  swipe = { x: e.clientX, y: e.clientY, id: e.pointerId };
});
window.addEventListener('pointerup', (e) => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x;
  const dy = e.clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)) stepStation(dx < 0 ? 1 : -1);
});

// ---------------------------------------------------------------------------
// Global listeners
// ---------------------------------------------------------------------------

$$('.modes__item').forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));

modalRoot.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeModal();
});

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (ui.view === 'radio') positionTiles(); }, 120);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (modalRoot.classList.contains('is-open')) closeModal();
    return;
  }
  if (e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
  if (modalRoot.classList.contains('is-open')) return;

  if (ui.view === 'radio') {
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepStation(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); stepStation(1); return; }
    if (e.code === 'Space' && !e.target.closest('button')) { e.preventDefault(); toggleRadioPlay(); return; }
    if (e.key === 'n' || e.key === 'N') { nextSong(); return; }
    if (e.key === 'p' || e.key === 'P') { prevSong(); return; }
    return;
  }
  if (ui.view === 'maker' && e.code === 'Space' && !e.target.closest('button')) {
    e.preventDefault();
    if (songMaker.playing) songMaker.stop();
    else songMaker.play();
  }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function boot() {
  const hash = location.hash.replace(/^#/, '');
  if (VIEWS.includes(hash)) ui.view = hash;
  if (!getStation(ui.activeStationId) && state.stations[0]) ui.activeStationId = state.stations[0].id;
  ui.transStationId = ui.activeStationId;
  renderView();
}

window.__airwave = { player, songMaker, state, ui, selectStation, stepStation };
boot();
