import { putAudio, readDuration, resolveSrc } from './db.js';
import {
  state, saveState, THEMES, COVER_PALETTES,
  getStation, getTrack, getTransition, stationsContaining, addTrackToStation,
  removeTrackFromStation, deleteTrack, deleteTransition,
  transitionAfter, modeAfter, setSongTransition,
} from './store.js';
import { RadioPlayer } from './player.js';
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

const PASSCODE = atob('RGVuaXphcmRhNA==');
const UNLOCK_KEY = 'airwave_studio_unlocked';
const LOCKED_VIEWS = ['transitions', 'library', 'maker'];

const ui = {
  view: 'radio',
  unlocked: (() => { try { return sessionStorage.getItem(UNLOCK_KEY) === '1'; } catch (_) { return false; } })(),
  pendingView: null,
  lockError: '',
  studioSongs: [],
  studioTrans: [],
  activeStationId: state.settings.selectedStationId || state.stations[0]?.id || null,
  transStationId: state.settings.selectedStationId || state.stations[0]?.id || null,
  librarySearch: '',
  recorderNote: '',
  recElapsed: 0,
};

const player = new RadioPlayer();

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
  const t = THEMES[st.theme] || THEMES.ember;
  if (st.id === 'st-dmenace') {
    return `<span class="tile__art tile__art--dmenace" aria-hidden="true">
      <span class="dm__stripes"></span>
      <span class="dm__slash"></span>
      <span class="dm__top">RADIO 01</span>
      <span class="dm__name">DMENACE</span>
      <span class="dm__tag">LATE NIGHT · LOUD</span>
    </span>`;
  }
  if (st.id === 'st-dkids') {
    return `<span class="tile__art tile__art--dkids" aria-hidden="true">
      <span class="dk__sun"></span>
      <span class="dk__star dk__star--1">★</span>
      <span class="dk__star dk__star--2">★</span>
      <span class="dk__star dk__star--3">★</span>
      <span class="dk__name">DKIDS</span>
      <span class="dk__tag">KIDS RADIO</span>
    </span>`;
  }
  const initials = esc(String(st.name || 'FM').replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'FM');
  return `<span class="tile__art tile__art--gen" style="--a:${t.a};--b:${t.b}" aria-hidden="true">
    <span class="gen__ring"></span>
    <span class="gen__name">${initials}</span>
    <span class="gen__tag">${name}</span>
  </span>`;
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
  const st = getStation(ui.activeStationId);

  const tiles = stations.map((st) => `<button class="tile" data-tile="${st.id}" type="button" aria-label="${esc(st.name)}">${stationLogoHTML(st)}<span class="tile__eq"><i></i><i></i><i></i></span></button>`).join('');
  const ticks = stations.map((st) => `<button type="button" data-tick="${st.id}" aria-label="Switch to ${esc(st.name)}"></button>`).join('');

  return `<section class="view radio-view">
    <div class="wheel-wrap">
      <div class="wheel" id="wheel">${tiles}</div>
      <div class="wheel-hints">
        <button class="arrow-btn" data-action="station-prev" type="button" aria-label="Previous station"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <div class="ticks" id="ticks">${ticks}</div>
        <button class="arrow-btn" data-action="station-next" type="button" aria-label="Next station"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <div class="now">
        <div class="now__station" id="nowStation">—</div>
        <div class="now__rule"><span></span><i>NOW PLAYING</i><span></span></div>
        <div class="now__song" id="nowSong">—</div>
        <div class="now__artist" id="nowArtist">—</div>
      </div>
      <div class="listen-state" id="listenState"><i></i><span>Tap a station to start listening</span></div>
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
  const wheel = $('#wheel');
  if (wheel) {
    $$('.tile', wheel).forEach((el) => {
      el.classList.toggle('is-playing', d.playing && d.station?.id === el.dataset.tile);
    });
  }
  const stateEl = $('#listenState');
  if (stateEl) {
    stateEl.classList.toggle('is-live', playing);
    const label = playing ? 'ON AIR' : onThis ? 'CONNECTING…' : 'TAP A STATION TO START LISTENING';
    const span = stateEl.querySelector('span');
    if (span) span.textContent = label;
  }
  document.title = playing
    ? `${d.inLink ? (d.transition?.name || 'DJ link') : (d.track?.title || 'Radio')} · ${st.name}`
    : 'Airwave Radio — DMENACE & DKIDS';
}

async function selectStation(id, { autoplay = true } = {}) {
  const st = getStation(id);
  if (!st) return;
  if (id === ui.activeStationId && autoplay) {
    // Re-clicking the current station simply makes sure it is playing.
    if (!(player.stationId === id && player.playing)) await player.playStation(id, 0);
    return;
  }
  ui.activeStationId = id;
  ui.transStationId = id;
  state.settings.selectedStationId = id;
  saveState();
  positionTiles();
  updateNowPlaying();
  if (autoplay) await player.playStation(id, 0);
  else if (player.stationId && player.stationId !== id) player.stop();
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
    toast('No songs on this station yet. Add some in the Song Maker tab.', 'info');
    return;
  }
  if (!(player.stationId === st.id && player.playing)) await player.playStation(st.id, 0);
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
  stopPreview();
};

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
        <button class="btn btn--ghost" data-action="lock-studio" type="button" title="Lock the studio">${icon('lock')}Lock studio</button>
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
      <div class="head-actions"><button class="btn btn--ghost" data-action="lock-studio" type="button" title="Lock the studio">${icon('lock')}Lock studio</button><button class="btn btn--primary" data-action="upload-tracks" type="button">${icon('upload')}Upload songs</button></div>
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
// Lock screen — studio tools are passcode protected
// ---------------------------------------------------------------------------

function renderLockView() {
  const target = ui.pendingView && VIEWS.includes(ui.pendingView) ? ui.pendingView : 'maker';
  const label = target === 'maker' ? 'Song Maker' : target === 'transitions' ? 'Transitions' : 'Library';
  return `<section class="view page lock-page">
    <div class="lock-card">
      <div class="lock-card__icon">${icon('lock')}</div>
      <p class="eyebrow">Studio locked</p>
      <h1>Enter the passcode</h1>
      <p class="lock-card__sub">Adding songs, transitions and stations is locked. Radio is open to everyone — unlock the studio to make changes.</p>
      <form id="lockForm" class="lock-form" autocomplete="off">
        <label class="lock-input">
          ${icon('lock')}
          <input id="lockCode" type="password" name="passcode" placeholder="Passcode" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Studio passcode" maxlength="40">
        </label>
        <button class="btn btn--primary" type="submit">${icon('check')}Unlock ${esc(label)}</button>
      </form>
      <p class="lock-error ${ui.lockError ? 'is-on' : ''}" id="lockError" role="alert">${esc(ui.lockError || '')}</p>
      <p class="lock-note">${icon('radio')}Just here to listen? Head back to <button class="link-btn" data-action="go-radio" type="button">Radio</button>.</p>
    </div>
  </section>`;
}

function unlockStudio() {
  ui.unlocked = true;
  ui.lockError = '';
  try { sessionStorage.setItem(UNLOCK_KEY, '1'); } catch (_) { /* ignore */ }
  const target = ui.pendingView && VIEWS.includes(ui.pendingView) ? ui.pendingView : 'maker';
  ui.pendingView = null;
  ui.view = target;
  if (target === 'transitions') ui.transStationId = ui.activeStationId;
  renderView();
}

function lockStudio() {
  ui.unlocked = false;
  ui.pendingView = null;
  ui.lockError = '';
  try { sessionStorage.removeItem(UNLOCK_KEY); } catch (_) { /* ignore */ }
  if (recorder && recorder.state === 'recording') { try { recorder.stop(); } catch (_) { /* ignore */ } }
  stopPreview();
  ui.view = 'radio';
  renderView();
  toast('Studio locked. Radio stays open.', 'info');
}

function attemptUnlock(code) {
  const value = String(code || '').trim();
  if (value === PASSCODE) {
    unlockStudio();
    return true;
  }
  ui.lockError = value ? 'Wrong passcode. Check the spelling and try again.' : 'Enter the passcode to unlock.';
  const card = $('.lock-card');
  if (card) {
    const err = $('#lockError');
    if (err) { err.textContent = ui.lockError; err.classList.add('is-on'); }
    const form = $('#lockForm');
    if (form) { form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); }
    const input = $('#lockCode');
    if (input) { input.select(); input.focus(); }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Song Maker view — upload your own songs and transitions
// ---------------------------------------------------------------------------

function studioFileRows(files) {
  if (!files.length) return '';
  return files.map((f) => `<div class="file-item"><span class="file-item__icon">${icon('music')}</span><span class="file-item__name">${esc(f.name)}</span><span class="file-item__size">${(f.size / 1048576).toFixed(1)} MB</span></div>`).join('');
}

function renderMakerView() {
  const stationOptions = state.stations.map((st) => `<option value="${st.id}" ${st.id === ui.activeStationId ? 'selected' : ''}>${esc(st.name)}</option>`).join('');
  const recording = recorder?.state === 'recording';
  return `<section class="view page view--studio">
    <header class="page-head">
      <div><p class="eyebrow">Your studio</p><h1>Song Maker</h1><p class="page-sub">Upload your own songs and transitions. They’re saved to this browser and can go straight onto DMENACE or DKIDS.</p></div>
      <div class="head-actions">
        <button class="btn btn--ghost" data-action="lock-studio" type="button">${icon('lock')}Lock studio</button>
      </div>
    </header>

    <div class="studio-grid">
      <div class="panel studio-panel">
        <div class="studio-panel__head">
          <span class="studio-panel__icon">${icon('music')}</span>
          <div><h3>Upload songs</h3><p>MP3, WAV, M4A, AAC, OGG or FLAC. Name files <code>Artist - Song.mp3</code> and we’ll split the artist and title for you.</p></div>
        </div>
        <label class="dropzone" id="studioSongDrop">
          <input type="file" id="studioSongInput" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.flac,.opus,.weba,.webm,.aif,.aiff" multiple hidden>
          <span class="dropzone__icon">${icon('upload')}</span>
          <strong>Drop songs here or click to browse</strong>
          <span>Add as many as you like</span>
        </label>
        <div class="file-list" id="studioSongList">${studioFileRows(ui.studioSongs)}</div>
        <div class="studio-row">
          <label class="field"><span>Add to station</span><select id="studioSongStation"><option value="">Just save to library</option>${stationOptions}</select></label>
          <button class="btn btn--primary" id="studioSongUpload" type="button" ${ui.studioSongs.length ? '' : 'disabled'}>${icon('upload')}Upload ${ui.studioSongs.length || ''} song${ui.studioSongs.length === 1 ? '' : 's'}</button>
        </div>
      </div>

      <div class="panel studio-panel">
        <div class="studio-panel__head">
          <span class="studio-panel__icon studio-panel__icon--alt">${icon('wave')}</span>
          <div><h3>Upload transitions</h3><p>Voice links, intros and drops. Once uploaded, pick them after any song in the Transitions tab.</p></div>
        </div>
        <label class="dropzone" id="studioTransDrop">
          <input type="file" id="studioTransInput" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.flac,.opus,.weba,.webm,.aif,.aiff" multiple hidden>
          <span class="dropzone__icon">${icon('upload')}</span>
          <strong>Drop transitions here or click to browse</strong>
          <span>Name them like “Intro into Neon Skyline”</span>
        </label>
        <div class="file-list" id="studioTransList">${studioFileRows(ui.studioTrans)}</div>
        <div class="studio-row studio-row--end">
          <button class="btn btn--primary" id="studioTransUpload" type="button" ${ui.studioTrans.length ? '' : 'disabled'}>${icon('upload')}Upload ${ui.studioTrans.length || ''} transition${ui.studioTrans.length === 1 ? '' : 's'}</button>
        </div>
      </div>
    </div>

    <div class="recorder ${recording ? 'is-recording' : ''}" id="recorder">
      <div class="recorder__icon">${icon('mic')}</div>
      <div class="recorder__body">
        <strong>Or record a voice link</strong>
        <span id="recorderStatus">${esc(ui.recorderNote || 'Ready when you are — 6 to 12 seconds of voice works best.')}</span>
      </div>
      <div class="recorder__actions">
        <button class="btn btn--primary ${recording ? 'is-recording' : ''}" id="recordBtn" data-action="record-toggle" type="button">${icon(recording ? 'stop' : 'mic')}<span>${recording ? 'Stop recording' : 'Start recording'}</span></button>
        <span class="rec-timer" id="recTimer">${fmtTime(ui.recElapsed)}</span>
      </div>
    </div>

    <p class="fine-print">${icon('sparkles')}Songs and transitions uploaded here stay in this browser. To set a handover, open the <strong>Transitions</strong> tab and choose a link for each song.</p>
  </section>`;
}

// ---------------------------------------------------------------------------
// Render dispatcher
// ---------------------------------------------------------------------------

function renderView() {
  const isLockedView = LOCKED_VIEWS.includes(ui.view) && !ui.unlocked;
  $$('.modes__item').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.view === ui.view);
    const locked = LOCKED_VIEWS.includes(b.dataset.view) && !ui.unlocked;
    b.classList.toggle('is-locked', locked);
  });
  $$('.modes__line i').forEach((dot, i) => dot.classList.toggle('is-on', i === VIEWS.indexOf(ui.view)));

  if (isLockedView) {
    ui.pendingView = ui.view;
    viewRoot.innerHTML = renderLockView();
    return;
  }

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
    bindStudio();
  }
}

function setView(view) {
  if (!VIEWS.includes(view)) view = 'radio';
  if (view === ui.view && !(LOCKED_VIEWS.includes(view) && !ui.unlocked)) return;
  if (ui.view === 'transitions' && recorder && recorder.state === 'recording') {
    try { recorder.stop(); } catch (_) { /* ignore */ }
  }
  stopPreview();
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

async function ingestFiles(files, kind, stationId = '', onProgress = null) {
  const isTrack = kind === 'track';
  let done = 0; let failed = 0;
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (onProgress) onProgress(i, files.length);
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
        if (stationId && getStation(stationId)) addTrackToStation(stationId, id);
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
  if (isTrack && stationId) { ui.activeStationId = stationId; ui.transStationId = stationId; state.settings.selectedStationId = stationId; }
  return { done, failed };
}

function bindStudio() {
  const songInput = $('#studioSongInput');
  const transInput = $('#studioTransInput');
  const songBtn = $('#studioSongUpload');
  const transBtn = $('#studioTransUpload');
  const songList = $('#studioSongList');
  const transList = $('#studioTransList');

  const sync = () => {
    if (songList) songList.innerHTML = studioFileRows(ui.studioSongs);
    if (transList) transList.innerHTML = studioFileRows(ui.studioTrans);
    if (songBtn) {
      songBtn.disabled = !ui.studioSongs.length;
      songBtn.innerHTML = `${icon('upload')}Upload ${ui.studioSongs.length || ''} song${ui.studioSongs.length === 1 ? '' : 's'}`.replace('  ', ' ');
    }
    if (transBtn) {
      transBtn.disabled = !ui.studioTrans.length;
      transBtn.innerHTML = `${icon('upload')}Upload ${ui.studioTrans.length || ''} transition${ui.studioTrans.length === 1 ? '' : 's'}`.replace('  ', ' ');
    }
  };

  const accept = (list, target) => {
    const all = Array.from(list || []);
    const audio = all.filter(isAudioFile);
    if (all.length && !audio.length) toast('Those files are not audio. Pick MP3, WAV, M4A, OGG or FLAC.', 'error');
    else if (audio.length < all.length) toast(`${all.length - audio.length} non-audio file${all.length - audio.length === 1 ? '' : 's'} skipped.`, 'info');
    if (!audio.length) return;
    target.push(...audio);
    sync();
  };

  if (songInput) songInput.addEventListener('change', () => { accept(songInput.files, ui.studioSongs); songInput.value = ''; });
  if (transInput) transInput.addEventListener('change', () => { accept(transInput.files, ui.studioTrans); transInput.value = ''; });

  const wireDrop = (zone, target) => {
    if (!zone) return;
    ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('is-drag'); }));
    ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('is-drag'); }));
    zone.addEventListener('drop', (e) => accept(e.dataTransfer?.files, target));
  };
  wireDrop($('#studioSongDrop'), ui.studioSongs);
  wireDrop($('#studioTransDrop'), ui.studioTrans);

  if (songBtn) songBtn.addEventListener('click', async () => {
    if (!ui.studioSongs.length || songBtn.disabled) return;
    const stationId = $('#studioSongStation')?.value || '';
    songBtn.disabled = true;
    const files = ui.studioSongs.slice();
    const { done, failed } = await ingestFiles(files, 'track', stationId, (i, n) => {
      songBtn.innerHTML = `${icon('wave')}Uploading ${i + 1} of ${n}…`;
    });
    ui.studioSongs = [];
    renderView();
    toast(`${done} song${done === 1 ? '' : 's'} added${failed ? `, ${failed} failed` : ''}.`, failed ? 'error' : 'success');
  });

  if (transBtn) transBtn.addEventListener('click', async () => {
    if (!ui.studioTrans.length || transBtn.disabled) return;
    transBtn.disabled = true;
    const files = ui.studioTrans.slice();
    const { done, failed } = await ingestFiles(files, 'transition', '', (i, n) => {
      transBtn.innerHTML = `${icon('wave')}Uploading ${i + 1} of ${n}…`;
    });
    ui.studioTrans = [];
    renderView();
    toast(`${done} transition${done === 1 ? '' : 's'} added${failed ? `, ${failed} failed` : ''}.`, failed ? 'error' : 'success');
  });

  sync();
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
    await selectStation(tile.dataset.tile);
    return;
  }
  const tick = e.target.closest('[data-tick]');
  if (tick) { await selectStation(tick.dataset.tick); return; }
  const tab = e.target.closest('[data-tab-station]');
  if (tab) { ui.transStationId = tab.dataset.tabStation; renderView(); return; }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  if (action === 'lock-studio') { lockStudio(); return; }
  if (action === 'go-radio') { setView('radio'); return; }

  switch (action) {
    case 'station-prev': await stepStation(-1); break;
    case 'station-next': await stepStation(1); break;
    case 'radio-play': await toggleRadioPlay(); break;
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

viewRoot.addEventListener('submit', (e) => {
  if (e.target.id === 'lockForm') {
    e.preventDefault();
    const input = $('#lockCode');
    attemptUnlock(input ? input.value : '');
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

window.__airwave = { player, state, ui, selectStation, stepStation, lockStudio, attemptUnlock };
boot();
