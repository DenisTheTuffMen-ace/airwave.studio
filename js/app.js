import { putAudio, readDuration, resolveSrc } from './db.js';
import {
  state, saveState, THEMES, COVER_PALETTES, coverForTrack, coverForStation,
  getStation, getTrack, getTransition, stationsContaining, addTrackToStation,
  removeTrackFromStation, deleteTrack, deleteTransition, deleteStation,
  stationDuration, transitionAfter,
} from './store.js';
import { RadioPlayer } from './player.js';
import { SongMaker, ROWS, ROOTS, SCALES, PRESETS } from './songmaker.js';
import {
  uid, esc, fmtTime, fmtLong, initials, hashString, clamp, titleFromFilename,
  prettyFilename, downloadBlob,
} from './utils.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const icon = (name, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

const viewRoot = $('#viewRoot');
const modalRoot = $('#modalRoot');
const toastRoot = $('#toastRoot');
const railStationsEl = $('#railStations');

const ui = {
  view: 'stations',
  selectedStationId: state.settings.selectedStationId || state.stations[0]?.id || null,
  librarySearch: '',
  recorderNote: '',
  recElapsed: 0,
};

const player = new RadioPlayer();
const songMaker = new SongMaker();

let previewAudio = null;
let previewId = null;

let recorder = null;
let recStream = null;
let recChunks = [];
let recTimer = null;
let recStart = 0;
let recDiscard = false;

let modalOnClose = null;

// ---------------------------------------------------------------------------
// Small view helpers
// ---------------------------------------------------------------------------

const VIEW_LABELS = { stations: 'Stations', library: 'Library', transitions: 'Transitions', maker: 'Song Maker' };

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.innerHTML = `${icon(type === 'error' ? 'x' : type === 'success' ? 'check' : 'wave')}<span>${esc(message)}</span>`;
  toastRoot.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-show'));
  setTimeout(() => {
    el.classList.remove('is-show');
    setTimeout(() => el.remove(), 260);
  }, 3600);
}

function coverHTML(track, cls = '') {
  const [a, b, c] = coverForTrack(track);
  return `<div class="cover ${cls}" style="--c1:${a};--c2:${b};--c3:${c}" aria-hidden="true"><span class="cover__disc"></span><span class="cover__initials">${esc(initials(track?.title || ''))}</span></div>`;
}

function idleCoverHTML(cls = '') {
  return `<div class="cover cover--idle ${cls}" aria-hidden="true"><span class="cover__disc"></span>${icon('wave')}</div>`;
}

function linkCoverHTML(cls = '') {
  return `<div class="cover cover--link ${cls}" aria-hidden="true"><span class="cover__disc"></span>${icon('wave')}</div>`;
}

function selectedStation() {
  let st = getStation(ui.selectedStationId);
  if (!st) {
    st = state.stations[0] || null;
    ui.selectedStationId = st?.id || null;
  }
  return st;
}

function slugify(text) {
  return String(text || 'airwave-track').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'airwave-track';
}

// ---------------------------------------------------------------------------
// Navigation / rail
// ---------------------------------------------------------------------------

function updateNav() {
  $$('.nav__item').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.view === ui.view));
  $('#crumbCurrent').textContent = VIEW_LABELS[ui.view] || 'Stations';
}

function updateRailLiveStates() {
  $$('.rail-station').forEach((el) => {
    const id = el.dataset.station;
    const active = id === ui.selectedStationId;
    const live = player.stationId === id && player.playing;
    el.classList.toggle('is-active', active);
    el.classList.toggle('is-live', live);
    const btn = el.querySelector('.rail-station__play');
    if (btn) {
      btn.innerHTML = icon(live ? 'pause' : 'play');
      btn.setAttribute('aria-label', `${live ? 'Pause' : 'Play'} ${getStation(id)?.name || 'station'}`);
    }
  });
}

function renderRail() {
  $('#brandName').textContent = (state.brand?.name || 'Airwave').toUpperCase();
  $('#navTrackCount').textContent = state.tracks.length;
  $('#navTransCount').textContent = state.transitions.length;
  railStationsEl.innerHTML = state.stations.map((st) => {
    const t = THEMES[st.theme] || THEMES.neon;
    const active = st.id === ui.selectedStationId;
    const live = player.stationId === st.id && player.playing;
    const n = st.trackIds.length;
    return `<div class="rail-station ${active ? 'is-active' : ''} ${live ? 'is-live' : ''}" data-station="${st.id}" style="--a:${t.a};--b:${t.b}">
      <button class="rail-station__main" data-rail-station="${st.id}" type="button">
        <span class="rail-station__dot"></span>
        <span class="rail-station__text"><strong>${esc(st.name)}</strong><small>${n} track${n === 1 ? '' : 's'} · ${fmtLong(stationDuration(st.id))}</small></span>
      </button>
      <button class="rail-station__play" data-rail-play="${st.id}" type="button" aria-label="${live ? 'Pause' : 'Play'} ${esc(st.name)}">${icon(live ? 'pause' : 'play')}</button>
    </div>`;
  }).join('') || '<p class="rail-empty">No stations yet. Create your first one.</p>';
  updateRailLiveStates();
}

function openSidebar() {
  $('#sidebar').classList.add('is-open');
  $('#mobileScrim').classList.add('is-open');
  document.body.classList.add('sidebar-open');
}
function closeSidebar() {
  $('#sidebar').classList.remove('is-open');
  $('#mobileScrim').classList.remove('is-open');
  document.body.classList.remove('sidebar-open');
}

function setView(view) {
  if (!VIEW_LABELS[view]) view = 'stations';
  if (view === ui.view) { closeSidebar(); return; }
  if (ui.view === 'transitions' && recorder && recorder.state === 'recording') {
    // Finish and save whatever has been recorded so far.
    try { recorder.stop(); } catch (_) { /* ignore */ }
  }
  stopPreview();
  if (ui.view === 'maker' && songMaker.els) songMaker.detach();
  ui.view = view;
  closeSidebar();
  updateNav();
  renderRail();
  renderView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------------------------
// Stations view
// ---------------------------------------------------------------------------

function stationCardHTML(st) {
  const t = THEMES[st.theme] || THEMES.neon;
  const active = st.id === ui.selectedStationId;
  const live = player.stationId === st.id && player.playing;
  const n = st.trackIds.length;
  return `<button class="station-card ${active ? 'is-active' : ''} ${live ? 'is-live' : ''}" data-action="select-station" data-id="${st.id}" type="button" style="--a:${t.a};--b:${t.b};--glow:${t.glow}">
    <span class="station-card__art">${icon('wave')}${live ? '<span class="live-dot"></span>' : ''}</span>
    <span class="station-card__body"><strong>${esc(st.name)}</strong><small>${n} track${n === 1 ? '' : 's'} · ${fmtLong(stationDuration(st.id))}</small></span>
    <span class="station-card__arrow">${icon('arrow')}</span>
  </button>`;
}

function renderStationHero(st) {
  const t = THEMES[st.theme] || THEMES.neon;
  const current = player.stationId === st.id;
  const live = current && player.playing;
  const tracks = st.trackIds.map(getTrack).filter(Boolean);
  const bars = Array.from({ length: 30 }, (_, i) => {
    const h = 16 + ((i * 37 + st.name.length * 13) % 74);
    return `<i style="--h:${h}%"></i>`;
  }).join('');
  const playLabel = live ? 'Pause station' : current ? 'Resume station' : 'Play station';
  return `<div class="station-hero" style="--sa:${t.a};--sb:${t.b};--glow:${t.glow}">
    <div class="station-hero__art" aria-hidden="true">
      <div class="hero-orb hero-orb--1"></div>
      <div class="hero-orb hero-orb--2"></div>
      <div class="hero-vinyl"><div class="hero-vinyl__label">${icon('wave')}<span>${esc(initials(st.name))}</span></div></div>
      <div class="hero-eq">${bars}</div>
    </div>
    <div class="station-hero__body">
      <div class="hero-badges">
        <span class="badge badge--live ${live ? 'is-live' : ''}"><i></i>${live ? 'ON AIR' : 'STATION'}</span>
        <span class="badge">${tracks.length} track${tracks.length === 1 ? '' : 's'}</span>
        <span class="badge">${fmtLong(stationDuration(st.id))} per loop</span>
      </div>
      <h2>${esc(st.name)}</h2>
      <p>${esc(st.description || 'Add a description in station settings.')}</p>
      <div class="hero-actions">
        <button class="btn btn--light btn--lg" data-action="play-station" data-id="${st.id}" type="button">${icon(live ? 'pause' : 'play')}<span>${playLabel}</span></button>
        <button class="btn btn--ghost-light" data-action="edit-station" data-id="${st.id}" type="button">${icon('settings')}Settings</button>
        <button class="btn btn--ghost-light" data-action="add-tracks" data-id="${st.id}" type="button">${icon('plus')}Add songs</button>
      </div>
      <div class="hero-foot">
        <span>${icon('wave')}DJ links: ${st.transitionMode === 'overlay' ? 'overlay / duck' : 'between songs'}</span>
        <span>${icon('clock')}${st.loop ? 'Loop on' : 'Loop off'}</span>
      </div>
    </div>
  </div>`;
}

function queueRowHTML(st, track, i, total) {
  const hasOverride = Object.prototype.hasOwnProperty.call(st.transitions, track.id);
  const raw = hasOverride ? st.transitions[track.id] : undefined;
  const transId = transitionAfter(st, track.id);
  const tr = transId ? getTransition(transId) : null;
  const defaultTr = st.defaultTransitionId ? getTransition(st.defaultTransitionId) : null;
  const isCurrent = player.stationId === st.id && player.index === i;
  const isPlaying = isCurrent && player.playing;
  const isLast = i === total - 1;
  const effectiveEnd = isLast && !st.loop;
  const options = state.transitions.map((t) => `<option value="${t.id}" ${hasOverride && raw === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  return `<div class="queue-row ${isCurrent ? 'is-current' : ''}" data-track-row="${track.id}">
    <div class="queue-row__main">
      <button class="queue-index" data-action="queue-play" data-index="${i}" type="button" aria-label="Play ${esc(track.title)}">
        ${isCurrent && isPlaying ? '<span class="eq"><i></i><i></i><i></i></span>' : `<span class="queue-num">${String(i + 1).padStart(2, '0')}</span>${icon('play')}`}
      </button>
      ${coverHTML(track, 'cover--sm')}
      <div class="queue-info"><strong>${esc(track.title)}</strong><span>${esc(track.artist)}${track.genre ? ` · ${esc(track.genre)}` : ''}</span></div>
      <span class="queue-duration">${fmtTime(track.duration)}</span>
      <div class="queue-actions">
        <button class="icon-btn icon-btn--sm" data-action="queue-up" data-index="${i}" ${i === 0 ? 'disabled' : ''} type="button" aria-label="Move up" title="Move up">${icon('up')}</button>
        <button class="icon-btn icon-btn--sm" data-action="queue-down" data-index="${i}" ${i === total - 1 ? 'disabled' : ''} type="button" aria-label="Move down" title="Move down">${icon('down')}</button>
        <button class="icon-btn icon-btn--sm icon-btn--danger" data-action="queue-remove" data-index="${i}" type="button" aria-label="Remove from station" title="Remove from station">${icon('trash')}</button>
      </div>
    </div>
    <div class="queue-row__link ${tr ? 'has-link' : ''}">
      <span class="link-line" aria-hidden="true"></span>
      <div class="link-chip">
        ${icon('wave')}
        <span class="link-label">${effectiveEnd ? 'End of station' : 'After this song'}</span>
        <select class="queue-transition-select" data-track="${track.id}" aria-label="Transition after ${esc(track.title)}">
          <option value="__default__" ${!hasOverride ? 'selected' : ''}>Station default${defaultTr ? ` — ${esc(defaultTr.name)}` : ' (none)'}</option>
          <option value="" ${hasOverride && raw === '' ? 'selected' : ''}>No transition — straight to next</option>
          ${options}
        </select>
        ${tr ? `<button class="link-preview" data-action="preview-transition" data-id="${tr.id}" type="button" aria-label="Preview ${esc(tr.name)}" title="Preview transition">${icon('play')}</button>` : ''}
      </div>
    </div>
  </div>`;
}

function renderStationsView() {
  const stations = state.stations;
  const st = selectedStation();
  const head = `<div class="page-head">
    <div>
      <p class="eyebrow">Your radio network</p>
      <h1>Pick a frequency.</h1>
      <p class="page-sub">Build stations, stack songs, and let your DJ links carry each track into the next.</p>
    </div>
    <div class="head-actions"><button class="btn btn--primary" data-action="new-station" type="button">${icon('plus')}New station</button></div>
  </div>`;

  if (!stations.length) {
    return `<section class="view">${head}<div class="empty-state empty-state--hero"><div class="empty-state__icon">${icon('radio')}</div><h3>No stations yet.</h3><p>Create your first station, then add songs and DJ links to it.</p><button class="btn btn--primary" data-action="new-station" type="button">${icon('plus')}Create a station</button></div></section>`;
  }

  const strip = `<div class="station-strip">${stations.map(stationCardHTML).join('')}<button class="station-add" data-action="new-station" type="button"><span>${icon('plus')}</span><strong>New station</strong><small>Start another frequency</small></button></div>`;

  if (!st) return `<section class="view">${head}${strip}</section>`;

  const tracks = st.trackIds.map(getTrack).filter(Boolean);
  const queue = tracks.length
    ? `<div class="queue-list">${tracks.map((track, i) => queueRowHTML(st, track, i, tracks.length)).join('')}</div>`
    : `<div class="empty-state empty-state--queue"><div class="empty-state__icon">${icon('music')}</div><h3>This station is quiet.</h3><p>Add songs from your library or upload fresh audio. Then choose which DJ link plays after each track.</p><div class="empty-actions"><button class="btn btn--primary" data-action="add-tracks" data-id="${st.id}" type="button">${icon('plus')}Add from library</button><button class="btn btn--ghost" data-action="upload-tracks" data-station="${st.id}" type="button">${icon('upload')}Upload songs</button></div></div>`;

  return `<section class="view">
    ${head}
    ${strip}
    ${renderStationHero(st)}
    <div class="section-head">
      <div><p class="eyebrow">Station queue</p><h3>${tracks.length} song${tracks.length === 1 ? '' : 's'} in rotation</h3></div>
      <div class="section-head__actions"><span class="mode-pill">${icon('wave')}${st.transitionMode === 'overlay' ? 'Overlay / duck' : 'Between songs'}</span><button class="btn btn--ghost btn--sm" data-action="add-tracks" data-id="${st.id}" type="button">${icon('plus')}Add songs</button></div>
    </div>
    ${queue}
    <p class="fine-print">${icon('sparkles')}Choose any transition in the <strong>After this song</strong> row to change how one track hands over to the next.</p>
  </section>`;
}

// ---------------------------------------------------------------------------
// Library view
// ---------------------------------------------------------------------------

function libRowHTML(t) {
  const isPlaying = player.singleTrackId === t.id && player.playing;
  const stations = stationsContaining(t.id);
  return `<div class="lib-row">
    <button class="row-play" data-action="play-track" data-id="${t.id}" type="button" aria-label="Play ${esc(t.title)}">${isPlaying ? '<span class="eq"><i></i><i></i><i></i></span>' : icon('play')}</button>
    ${coverHTML(t, 'cover--md')}
    <div class="lib-info"><strong>${esc(t.title)}</strong><span>${esc(t.artist)}</span></div>
    <span class="tag">${esc(t.genre || 'Track')}</span>
    <span class="lib-duration">${fmtTime(t.duration)}</span>
    <div class="lib-stations">${stations.length ? stations.map((s) => {
      const th = THEMES[s.theme] || THEMES.neon;
      return `<span class="station-chip" style="--a:${th.a};--b:${th.b}"><i></i>${esc(s.name)}</span>`;
    }).join('') : '<span class="muted">Not in a station</span>'}</div>
    <div class="lib-actions">
      <button class="icon-btn icon-btn--sm" data-action="edit-track" data-id="${t.id}" type="button" aria-label="Edit ${esc(t.title)}" title="Edit details">${icon('edit')}</button>
      <button class="icon-btn icon-btn--sm icon-btn--danger" data-action="delete-track" data-id="${t.id}" type="button" aria-label="Delete ${esc(t.title)}" title="Delete track">${icon('trash')}</button>
    </div>
  </div>`;
}

function libraryListHTML() {
  if (!state.tracks.length) {
    return `<div class="empty-state empty-state--hero"><div class="empty-state__icon">${icon('library')}</div><h3>Your library is empty.</h3><p>Upload songs from your device or make one in the Song Maker tab.</p><div class="empty-actions"><button class="btn btn--primary" data-action="upload-tracks" type="button">${icon('upload')}Upload songs</button><button class="btn btn--ghost" data-action="go-maker" type="button">${icon('sparkles')}Open Song Maker</button></div></div>`;
  }
  const q = ui.librarySearch.trim().toLowerCase();
  const list = state.tracks.filter((t) => {
    if (!q) return true;
    const haystack = [t.title, t.artist, t.genre, ...stationsContaining(t.id).map((s) => s.name)].join(' ').toLowerCase();
    return haystack.includes(q);
  });
  if (!list.length) return `<div class="empty-state empty-state--sm"><div class="empty-state__icon">${icon('search')}</div><h3>No tracks match “${esc(ui.librarySearch)}”.</h3><p>Try a different title, artist or genre.</p></div>`;
  return `<div class="lib-list">${list.map(libRowHTML).join('')}</div>`;
}

function renderLibraryView() {
  const total = state.tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
  return `<section class="view">
    <div class="page-head">
      <div><p class="eyebrow">Your sound</p><h1>Music library.</h1><p class="page-sub">Every song you upload or create lives here. Add them to as many stations as you like.</p></div>
      <div class="head-actions"><button class="btn btn--primary" data-action="upload-tracks" type="button">${icon('upload')}Upload songs</button></div>
    </div>
    <div class="library-toolbar">
      <label class="search">${icon('search')}<input id="librarySearch" type="search" placeholder="Search title, artist, genre or station…" value="${esc(ui.librarySearch)}" autocomplete="off"></label>
      <div class="toolbar-stats"><strong>${state.tracks.length}</strong> track${state.tracks.length === 1 ? '' : 's'}<span>·</span><strong>${fmtLong(total)}</strong> of audio</div>
    </div>
    <div id="libraryList">${libraryListHTML()}</div>
    <p class="fine-print">${icon('clock')}Uploaded audio is stored privately in this browser. Built-in demo tracks ship with the site so it works straight away.</p>
  </section>`;
}

// ---------------------------------------------------------------------------
// Transitions view
// ---------------------------------------------------------------------------

function transitionUses(trId) {
  let count = 0;
  state.stations.forEach((st) => {
    st.trackIds.forEach((trackId) => {
      if (transitionAfter(st, trackId) === trId) count++;
    });
  });
  return count;
}

function waveBarsHTML(tr) {
  const h = hashString(tr.id + tr.name);
  return Array.from({ length: 34 }, (_, i) => {
    const v = 18 + ((h >> (i % 24)) + i * 17) % 72;
    return `<i style="--h:${v}%"></i>`;
  }).join('');
}

function transitionCardHTML(tr) {
  const uses = transitionUses(tr.id);
  return `<article class="transition-card ${previewId === tr.id ? 'is-previewing' : ''}" data-transition-card="${tr.id}">
    <div class="trans-art">
      <div class="wave-bars">${waveBarsHTML(tr)}</div>
      <button class="trans-play" data-action="preview-transition" data-id="${tr.id}" type="button" aria-label="Preview ${esc(tr.name)}">${icon(previewId === tr.id && previewAudio && !previewAudio.paused ? 'pause' : 'play')}</button>
    </div>
    <div class="trans-body">
      <div class="trans-info"><h4>${esc(tr.name)}</h4><p>${fmtTime(tr.duration)} · after ${uses} song${uses === 1 ? '' : 's'}</p></div>
      <div class="trans-actions">
        <button class="icon-btn icon-btn--sm" data-action="edit-transition" data-id="${tr.id}" type="button" aria-label="Rename ${esc(tr.name)}" title="Rename">${icon('edit')}</button>
        <button class="icon-btn icon-btn--sm icon-btn--danger" data-action="delete-transition" data-id="${tr.id}" type="button" aria-label="Delete ${esc(tr.name)}" title="Delete">${icon('trash')}</button>
      </div>
    </div>
  </article>`;
}

function renderTransitionsView() {
  const recording = recorder?.state === 'recording';
  const list = state.transitions.length
    ? `<div class="transition-grid">${state.transitions.map(transitionCardHTML).join('')}</div>`
    : `<div class="empty-state empty-state--sm"><div class="empty-state__icon">${icon('wave')}</div><h3>No transitions yet.</h3><p>Upload a voice clip or sound effect, or record one right here with your mic.</p><button class="btn btn--primary" data-action="upload-transitions" type="button">${icon('upload')}Upload transitions</button></div>`;
  return `<section class="view">
    <div class="page-head">
      <div><p class="eyebrow">DJ links &amp; drops</p><h1>Transitions.</h1><p class="page-sub">The voice links, intros and sound effects that talk up one song and hand over to the next.</p></div>
      <div class="head-actions"><button class="btn btn--ghost" data-action="record-toggle" type="button">${icon(recording ? 'stop' : 'mic')}<span>${recording ? 'Stop recording' : 'Record voice'}</span></button><button class="btn btn--primary" data-action="upload-transitions" type="button">${icon('upload')}Upload audio</button></div>
    </div>
    <div class="recorder-card ${recording ? 'is-recording' : ''}" id="recorderCard">
      <div class="recorder-card__icon">${icon('mic')}</div>
      <div class="recorder-card__body">
        <p class="eyebrow">Built-in mic</p>
        <h3>Record a DJ link</h3>
        <p>Talk about the song that's ending and introduce the next one. We'll save it as a transition you can drop after any track.</p>
        <div class="recorder-status" id="recorderStatus">${esc(ui.recorderNote || 'Ready when you are. 10–15 seconds is plenty for a radio link.')}</div>
      </div>
      <div class="recorder-card__actions">
        <button class="btn btn--primary ${recording ? 'is-recording' : ''}" id="recordBtn" data-action="record-toggle" type="button">${icon(recording ? 'stop' : 'mic')}<span>${recording ? 'Stop recording' : 'Start recording'}</span></button>
        <span class="rec-timer" id="recTimer">${fmtTime(ui.recElapsed)}</span>
      </div>
    </div>
    <div class="section-head">
      <div><p class="eyebrow">Your drop library</p><h3>${state.transitions.length} transition${state.transitions.length === 1 ? '' : 's'}</h3></div>
    </div>
    ${list}
    <p class="fine-print">${icon('sparkles')}To use one: open a station, find a song's <strong>After this song</strong> row and pick the transition. Station settings hold a default for every song.</p>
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
  const stationOptions = state.stations.map((st) => `<option value="${st.id}" ${st.id === ui.selectedStationId ? 'selected' : ''}>${esc(st.name)}</option>`).join('');

  return `<section class="view view--maker">
    <div class="page-head">
      <div><p class="eyebrow">Built-in studio</p><h1>Song Maker.</h1><p class="page-sub">Tap out a beat, shape a bassline and melody, then save it to your library as a real playable track.</p></div>
      <div class="head-actions">
        <button class="btn btn--ghost" id="makerRandom" type="button">${icon('sparkles')}Surprise me</button>
        <button class="btn btn--ghost" id="makerClear" type="button">${icon('trash')}Clear</button>
      </div>
    </div>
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
          <h3>From loop to library.</h3>
          <p>We'll render your loop as an audio track, add it to your library, and drop it into a station if you pick one.</p>
          <label class="field"><span>Artist name</span><input id="makerArtist" maxlength="60" value="${esc(state.brand.name || 'Airwave')}" autocomplete="off"></label>
          <label class="field"><span>Add to station</span><select id="makerStation"><option value="">Just save to library</option>${stationOptions}</select></label>
          <button class="btn btn--primary btn--block" id="makerSave" type="button">${icon('plus')}Save to library</button>
          <button class="btn btn--ghost btn--block" id="makerExport" type="button">${icon('download')}Export WAV</button>
          <p class="maker-fine">Renders ${m.bars} bars at ${m.bpm} BPM as a 16-bit WAV.</p>
        </div>
        <div class="panel maker-tip">
          <div class="tip-icon">${icon('headphones')}</div>
          <div><strong>Try this</strong><p>Start with the Neon Drive preset, turn off a few hats, then add two or three lead notes. Simple loops sound best on radio.</p></div>
        </div>
      </aside>
    </div>
  </section>`;
}

// ---------------------------------------------------------------------------
// Render dispatcher
// ---------------------------------------------------------------------------

function renderView() {
  if (ui.view === 'maker' && songMaker.els) songMaker.detach();
  if (ui.view !== 'maker' && songMaker.els) songMaker.detach();

  if (ui.view === 'stations') viewRoot.innerHTML = renderStationsView();
  else if (ui.view === 'library') viewRoot.innerHTML = renderLibraryView();
  else if (ui.view === 'transitions') viewRoot.innerHTML = renderTransitionsView();
  else if (ui.view === 'maker') {
    viewRoot.innerHTML = renderMakerView();
    songMaker.attach(viewRoot, { onSave: handleMakerSave, onExport: handleMakerExport });
  }
  updateNav();
}

// ---------------------------------------------------------------------------
// Player UI
// ---------------------------------------------------------------------------

function updatePlayerUI() {
  const d = player.getDisplay();
  const eyebrow = $('#playerEyebrow');
  const title = $('#playerTitle');
  const artist = $('#playerArtist');
  const coverEl = $('#playerCover');

  if (d.status === 'idle') {
    eyebrow.textContent = 'READY WHEN YOU ARE';
    title.textContent = 'Pick a station to go live';
    artist.textContent = 'Your music. Your airwaves.';
    coverEl.className = 'cover cover--player cover--idle';
    coverEl.removeAttribute('style');
    coverEl.innerHTML = `<span class="cover__disc"></span>${icon('wave')}`;
  } else if (d.inLink) {
    eyebrow.textContent = `${d.playing ? 'ON AIR' : 'PAUSED'} · ${(d.station?.name || 'STATION').toUpperCase()} · DJ LINK`;
    title.textContent = d.transition?.name || 'DJ link';
    artist.textContent = `Up next · ${d.upNext?.title || 'next track'}`;
    coverEl.className = 'cover cover--player cover--link';
    coverEl.removeAttribute('style');
    coverEl.innerHTML = `<span class="cover__disc"></span>${icon('wave')}`;
  } else {
    eyebrow.textContent = `${d.playing ? 'ON AIR' : 'PAUSED'} · ${(d.station?.name || 'LIBRARY PREVIEW').toUpperCase()}`;
    title.textContent = d.track?.title || 'Loading…';
    artist.textContent = `${d.track?.artist || ''}${d.station ? ` · ${d.station.name}` : ' · One-off preview'}`;
    const [a, b, c] = coverForTrack(d.track);
    coverEl.className = 'cover cover--player';
    coverEl.style.setProperty('--c1', a);
    coverEl.style.setProperty('--c2', b);
    coverEl.style.setProperty('--c3', c);
    coverEl.innerHTML = `<span class="cover__disc"></span><span class="cover__initials">${esc(initials(d.track?.title || ''))}</span>`;
  }

  $('#playIcon').innerHTML = `<use href="#i-${d.playing ? 'pause' : 'play'}"></use>`;
  $('#playBtn').setAttribute('aria-label', d.playing ? 'Pause' : 'Play');
  $('#player').classList.toggle('is-playing', d.playing);

  const pct = d.duration > 0 ? clamp(d.currentTime / d.duration, 0, 1) * 100 : 0;
  $('#progressFill').style.width = `${pct}%`;
  $('#progress').setAttribute('aria-valuenow', String(Math.round(pct)));
  $('#curTime').textContent = fmtTime(d.currentTime);
  $('#durTime').textContent = fmtTime(d.duration);

  const pill = $('#onAirPill');
  pill.classList.toggle('is-live', d.playing);
  pill.querySelector('span').textContent = d.playing ? 'ON AIR' : 'STANDBY';

  const vol = $('#volumeSlider');
  if (document.activeElement !== vol) vol.value = String(Math.round(d.baseVolume * 100));

  updateRailLiveStates();

  const heroBtn = document.querySelector('.station-hero [data-action="play-station"]');
  if (heroBtn) {
    const current = d.station && heroBtn.dataset.id === d.station.id;
    const label = current ? (d.playing ? 'Pause station' : 'Resume station') : 'Play station';
    heroBtn.innerHTML = `${icon(current && d.playing ? 'pause' : 'play')}<span>${label}</span>`;
  }

  document.title = d.playing
    ? `${d.inLink ? (d.transition?.name || 'DJ link') : (d.track?.title || 'Radio')} — ${d.station?.name || 'Airwave'}`
    : 'Airwave Studio — Your music. Your airwaves.';
}

player.onUpdate = updatePlayerUI;
player.onTrackChange = () => {
  if (ui.view === 'stations') renderView();
  else if (ui.view === 'library') {
    const list = $('#libraryList');
    if (list) list.innerHTML = libraryListHTML();
  }
  updatePlayerUI();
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
// Preview + voice recorder
// ---------------------------------------------------------------------------

function updatePreviewButtons() {
  $$('[data-action="preview-transition"]').forEach((btn) => {
    const active = previewId === btn.dataset.id && previewAudio && !previewAudio.paused;
    btn.innerHTML = icon(active ? 'pause' : 'play');
    btn.classList.toggle('is-playing', !!active);
  });
  $$('[data-transition-card]').forEach((card) => card.classList.toggle('is-previewing', card.dataset.transitionCard === previewId));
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
    if (!url) throw new Error('Audio file is missing.');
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
  if (status) status.textContent = active ? 'Recording… talk naturally, then hit stop.' : (ui.recorderNote || 'Ready when you are. 10–15 seconds is plenty for a radio link.');
  const timer = $('#recTimer');
  if (timer) timer.textContent = fmtTime(ui.recElapsed);
  const card = $('#recorderCard');
  if (card) card.classList.toggle('is-recording', active);
  const headBtn = document.querySelector('.head-actions [data-action="record-toggle"]');
  if (headBtn) headBtn.innerHTML = `${icon(active ? 'stop' : 'mic')}<span>${active ? 'Stop recording' : 'Record voice'}</span>`;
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
    ui.recorderNote = `Saved as “Recorded link ${n}”. Rename it or assign it after any song.`;
    updateRailSafe();
    if (ui.view === 'transitions') renderView();
    else updateRecorderUI();
    toast('Voice link saved. Assign it after any song in a station.', 'success');
  } catch (err) {
    console.error(err);
    recChunks = [];
    ui.recorderNote = 'The recording could not be saved.';
    updateRecorderUI();
    toast(`Could not save the recording: ${err.message}`, 'error');
  }
}

function updateRailSafe() {
  // Re-render the rail only; keeps the current view untouched.
  renderRail();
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
  const artist = (artistEl?.value || '').trim() || state.brand.name || 'Airwave';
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
    renderRail();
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
// Modal infrastructure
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
    const focusable = modalRoot.querySelector('.modal input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), .modal select, .modal textarea, .modal button:not([data-close])');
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

function confirmDialog({ title, message, confirmLabel = 'Delete', danger = true }) {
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
        <div><p class="eyebrow">${danger ? 'Please confirm' : 'One moment'}</p><h3>${esc(title)}</h3></div>
        <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
      </div>
      <div class="modal-body"><p class="confirm-text">${esc(message)}</p></div>
      <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" id="confirmOk" type="button">${esc(confirmLabel)}</button></div></div>
    `, { onClose: () => { if (!settled) { settled = true; resolve(false); } } });
    $('#confirmOk')?.addEventListener('click', () => finish(true));
  });
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------

function openHelpModal() {
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">Quick start</p><h3>How to add audio</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <div class="modal-body">
      <ol class="help-steps">
        <li><span>1</span><div><strong>Add songs</strong><p>Hit <em>Add audio</em> or open <em>Library → Upload songs</em>. Pick one or several audio files. Titles come from filenames like <code>Artist - Song.mp3</code>.</p></div></li>
        <li><span>2</span><div><strong>Add transitions</strong><p>Open <em>Transitions</em> to upload DJ voice clips or sound effects, or record a link with your mic.</p></div></li>
        <li><span>3</span><div><strong>Attach them in a station</strong><p>Open a station and use the <em>After this song</em> dropdown under each track. Choose a transition, or leave the station default.</p></div></li>
        <li><span>4</span><div><strong>Choose the handover style</strong><p><em>Overlay / duck</em> fades the song down while the link talks over the outro. <em>Between songs</em> lets the song finish, plays the link, then starts the next track.</p></div></li>
        <li><span>5</span><div><strong>Go live</strong><p>Press play on the station. Use <em>Next</em> to trigger the same transition handover manually.</p></div></li>
      </ol>
      <p class="form-note">${icon('clock')}Audio you upload here is stored privately in this browser. To make a station public for every visitor, its audio needs to be built into the site files — send the songs over and they can be wired in.</p>
    </div>
    <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--primary" data-close type="button">Got it</button></div></div>
  `);
}

function openStationModal(stationId = null) {
  const existing = stationId ? getStation(stationId) : null;
  const isEdit = !!existing;
  const st = existing || { name: '', description: '', theme: 'lime', defaultTransitionId: null, transitionMode: 'overlay', loop: true };
  const themeSwatches = Object.entries(THEMES).map(([key, t]) => `<label class="theme-swatch"><input type="radio" name="stationTheme" value="${key}" ${st.theme === key ? 'checked' : ''}><span class="theme-swatch__dot" style="--a:${t.a};--b:${t.b}"></span><span class="theme-swatch__name">${esc(t.label)}</span></label>`).join('');
  const transOpts = `<option value="">No default transition</option>${state.transitions.map((t) => `<option value="${t.id}" ${st.defaultTransitionId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}`;
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">${isEdit ? 'Station settings' : 'New frequency'}</p><h3>${isEdit ? 'Edit station' : 'Create a station'}</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <form id="stationForm">
      <div class="modal-body">
        <label class="field"><span>Station name</span><input id="stName" maxlength="40" required placeholder="e.g. Sunday Soul Club" value="${esc(st.name)}" autocomplete="off"></label>
        <label class="field"><span>Description</span><textarea id="stDesc" rows="2" maxlength="160" placeholder="What does this station feel like?">${esc(st.description || '')}</textarea></label>
        <div class="field"><span>Colour theme</span><div class="theme-swatches">${themeSwatches}</div></div>
        <div class="form-grid">
          <label class="field"><span>Default transition</span><select id="stDefault">${transOpts}</select></label>
          <label class="field"><span>When a song ends</span><select id="stMode"><option value="overlay" ${st.transitionMode === 'overlay' ? 'selected' : ''}>Overlay / duck the outro</option><option value="between" ${st.transitionMode === 'between' ? 'selected' : ''}>Play fully between songs</option></select></label>
        </div>
        <label class="checkline"><input type="checkbox" id="stLoop" ${st.loop !== false ? 'checked' : ''}><span><strong>Loop the station</strong><small>After the last song, wrap back to the first and keep the radio running.</small></span></label>
        <p class="form-note">Individual songs can override the default in the station queue. Overlay is best for DJ voice links; between songs is best for station IDs and sound effects.</p>
      </div>
      <div class="modal-foot modal-foot--between">
        ${isEdit ? `<button class="btn btn--danger-ghost" id="stDelete" type="button">${icon('trash')}Delete station</button>` : '<span></span>'}
        <div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--primary" type="submit">${isEdit ? 'Save changes' : 'Create station'}</button></div>
      </div>
    </form>
  `);
  const modal = modalRoot.querySelector('.modal');
  modal.querySelector('#stationForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = modal.querySelector('#stName').value.trim();
    if (!name) { modal.querySelector('#stName').focus(); return; }
    const data = {
      name,
      description: modal.querySelector('#stDesc').value.trim(),
      theme: modal.querySelector('input[name="stationTheme"]:checked')?.value || 'lime',
      defaultTransitionId: modal.querySelector('#stDefault').value || null,
      transitionMode: modal.querySelector('#stMode').value === 'between' ? 'between' : 'overlay',
      loop: modal.querySelector('#stLoop').checked,
    };
    if (existing) {
      Object.assign(existing, data);
    } else {
      const newSt = { id: uid('st'), ...data, trackIds: [], transitions: {} };
      state.stations.push(newSt);
      ui.selectedStationId = newSt.id;
      state.settings.selectedStationId = newSt.id;
    }
    saveState();
    closeModal();
    renderRail();
    ui.view = 'stations';
    renderView();
    toast(existing ? `“${name}” updated.` : `“${name}” is on the air. Add some songs.`, 'success');
  });
  modal.querySelector('#stDelete')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `Delete “${st.name}”?`,
      message: 'The station and its queue will be removed. Your songs and transitions stay in your library.',
      confirmLabel: 'Delete station',
    });
    if (!ok) return;
    if (player.stationId === st.id) player.stop();
    deleteStation(st.id);
    ui.selectedStationId = state.settings.selectedStationId || state.stations[0]?.id || null;
    renderRail();
    ui.view = 'stations';
    renderView();
    toast('Station deleted.', 'info');
  });
}

function openAddTracksModal(stationId) {
  const st = getStation(stationId);
  if (!st) return;
  const available = state.tracks.filter((t) => !st.trackIds.includes(t.id));
  const body = available.length
    ? `<div class="pick-list">${available.map((t) => `<label class="pick-row"><input type="checkbox" value="${t.id}"><span class="pick-check">${icon('check')}</span>${coverHTML(t, 'cover--sm')}<span class="pick-info"><strong>${esc(t.title)}</strong><small>${esc(t.artist)} · ${fmtTime(t.duration)}</small></span></label>`).join('')}</div>`
    : `<div class="empty-state empty-state--sm"><div class="empty-state__icon">${icon('check')}</div><h3>Every library song is already here.</h3><p>Upload something new to keep this station growing.</p></div>`;
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">${esc(st.name)}</p><h3>Add songs from your library</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <div class="modal-body">${body}</div>
    <div class="modal-foot modal-foot--between">
      <button class="btn btn--ghost" id="pickUpload" type="button">${icon('upload')}Upload new songs</button>
      <div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--primary" id="pickAdd" type="button" ${available.length ? 'disabled' : ''}>${icon('plus')}Add selected</button></div>
    </div>
  `);
  const modal = modalRoot.querySelector('.modal');
  const addBtn = modal.querySelector('#pickAdd');
  const checkedIds = () => $$('input[type="checkbox"]:checked', modal).map((i) => i.value);
  const sync = () => {
    const n = checkedIds().length;
    addBtn.disabled = n === 0;
    addBtn.innerHTML = `${icon('plus')}Add ${n || ''} selected`.replace('  ', ' ');
  };
  modal.addEventListener('change', (e) => { if (e.target.matches('input[type="checkbox"]')) sync(); });
  addBtn.addEventListener('click', () => {
    const ids = checkedIds();
    if (!ids.length) return;
    ids.forEach((id) => addTrackToStation(st.id, id));
    saveState();
    closeModal();
    ui.selectedStationId = st.id;
    state.settings.selectedStationId = st.id;
    renderRail();
    renderView();
    toast(`Added ${ids.length} song${ids.length === 1 ? '' : 's'} to ${st.name}.`, 'success');
  });
  modal.querySelector('#pickUpload').addEventListener('click', () => {
    closeModal();
    openUploadModal({ kind: 'track', stationId: st.id });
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
        <label class="field"><span>Genre</span><input id="trGenre" maxlength="30" value="${esc(t.genre || '')}" placeholder="e.g. Synthwave" autocomplete="off"></label>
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
    updatePlayerUI();
    renderView();
    toast('Track details updated.', 'success');
  });
}

function openTransitionModal(id) {
  const tr = getTransition(id);
  if (!tr) return;
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">Transition</p><h3>Rename transition</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <form id="transForm">
      <div class="modal-body">
        <label class="field"><span>Name</span><input id="tsName" maxlength="70" required value="${esc(tr.name)}" autocomplete="off"></label>
        <p class="form-note">A clear name like “Intro link — Midnight Coast” makes it easy to spot in the station queue.</p>
      </div>
      <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--primary" type="submit">Save name</button></div></div>
    </form>
  `);
  modalRoot.querySelector('#transForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = modalRoot.querySelector('#tsName').value.trim();
    if (!name) return;
    tr.name = name;
    saveState();
    closeModal();
    if (ui.view === 'stations' || ui.view === 'transitions') renderView();
    toast('Transition renamed.', 'success');
  });
}

function openQueueModal() {
  const d = player.getDisplay();
  const st = d.station || selectedStation();
  if (!st) {
    showModal(`<div class="modal-head"><div><p class="eyebrow">Up next</p><h3>Nothing queued yet</h3></div><button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button></div><div class="modal-body"><p class="confirm-text">Pick a station and add a song, then hit play.</p></div><div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--primary" data-close type="button">Close</button></div></div>`);
    return;
  }
  const rows = st.trackIds.map((id, i) => {
    const t = getTrack(id);
    if (!t) return '';
    const trId = transitionAfter(st, id);
    const tr = trId ? getTransition(trId) : null;
    const current = d.station?.id === st.id && d.index === i;
    return `<button class="queue-modal-row ${current ? 'is-current' : ''}" data-jump="${i}" type="button">
      <span class="queue-modal-num">${current && d.playing ? '<span class="eq"><i></i><i></i><i></i></span>' : String(i + 1).padStart(2, '0')}</span>
      ${coverHTML(t, 'cover--sm')}
      <span class="queue-modal-info"><strong>${esc(t.title)}</strong><small>${esc(t.artist)} · ${fmtTime(t.duration)}${tr ? ` · ${icon('wave')} ${esc(tr.name)}` : ''}</small></span>
      ${icon('play')}
    </button>`;
  }).join('');
  showModal(`
    <div class="modal-head">
      <div><p class="eyebrow">${esc(st.name)}</p><h3>Up next</h3></div>
      <button class="icon-btn modal-x" data-close type="button" aria-label="Close">${icon('x')}</button>
    </div>
    <div class="modal-body"><div class="queue-modal-list">${rows || '<p class="confirm-text">This station has no songs yet.</p>'}</div></div>
    <div class="modal-foot"><span class="fine-print">${icon('wave')}Each song shows the link that plays after it.</span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Close</button></div></div>
  `);
  $$('[data-jump]', modalRoot).forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.jump);
      closeModal();
      if (player.stationId === st.id) await player.jumpTo(idx);
      else await player.playStation(st.id, idx);
    });
  });
}

function isAudioFile(file) {
  return (file.type && file.type.startsWith('audio/')) || /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|weba|webm|aiff?|mp4)$/i.test(file.name);
}

function openUploadModal({ kind = 'track', stationId = '' } = {}) {
  const isTrack = kind === 'track';
  const chosenStation = stationId || ui.selectedStationId || state.stations[0]?.id || '';
  const stationOptions = state.stations.map((s) => `<option value="${s.id}" ${s.id === chosenStation ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  const transOptions = state.transitions.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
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
      ${isTrack ? `<div class="form-grid">
        <label class="field"><span>Add to station</span><select id="uploadStation"><option value="">Don't add to a station yet</option>${stationOptions}</select></label>
        <label class="field"><span>Transition after each song</span><select id="uploadTransition"><option value="">Use station default</option>${transOptions}<option value="__none__">No transition — straight to next</option></select></label>
      </div>
      <p class="form-note">Titles come from filenames like <code>Artist - Song Title.mp3</code>. You can edit every detail in your library later.</p>` : `<p class="form-note">Give each file a clear name like <code>Intro link - Midnight Coast.mp3</code>. You can rename it after uploading.</p>`}
    </div>
    <div class="modal-foot"><span></span><div class="modal-foot__right"><button class="btn btn--ghost" data-close type="button">Cancel</button><button class="btn btn--primary" id="uploadConfirm" type="button" disabled>${icon('upload')}Upload 0 ${isTrack ? 'songs' : 'transitions'}</button></div></div>
  `);

  const modal = modalRoot.querySelector('.modal');
  const fileInput = modal.querySelector('#fileInput');
  const dropzone = modal.querySelector('#dropzone');
  const fileList = modal.querySelector('#fileList');
  const confirmBtn = modal.querySelector('#uploadConfirm');
  const stationSelect = modal.querySelector('#uploadStation');
  const transSelect = modal.querySelector('#uploadTransition');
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
  if (stationSelect && transSelect) {
    const syncTrans = () => { transSelect.disabled = !stationSelect.value; };
    stationSelect.addEventListener('change', syncTrans);
    syncTrans();
  }

  confirmBtn.addEventListener('click', async () => {
    if (!files.length || confirmBtn.disabled) return;
    confirmBtn.disabled = true;
    const stationIdChosen = stationSelect?.value || '';
    const transitionChoice = transSelect?.value || '';
    let done = 0;
    let failed = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      confirmBtn.innerHTML = `${icon('wave')}Uploading ${i + 1} of ${files.length}…`;
      try {
        if (isTrack) {
          const id = uid('tr');
          const key = `track:${id}`;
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
          const meta = titleFromFilename(file.name);
          const track = {
            id, title: meta.title, artist: meta.artist, genre: 'Uploaded', duration,
            src: { kind: 'idb', key }, cover: hashString(id + file.name) % COVER_PALETTES.length, createdAt: Date.now(),
          };
          state.tracks.push(track);
          if (stationIdChosen && getStation(stationIdChosen)) {
            addTrackToStation(stationIdChosen, id);
            if (transitionChoice === '__none__') getStation(stationIdChosen).transitions[id] = '';
            else if (transitionChoice) getStation(stationIdChosen).transitions[id] = transitionChoice;
          }
        } else {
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
    if (isTrack && stationIdChosen) {
      ui.selectedStationId = stationIdChosen;
      state.settings.selectedStationId = stationIdChosen;
    }
    renderRail();
    if (ui.view === 'stations' || ui.view === 'library' || ui.view === 'transitions') renderView();
    toast(`${done} ${isTrack ? 'song' : 'transition'}${done === 1 ? '' : 's'} added${failed ? `, ${failed} failed` : ''}.`, failed ? 'error' : 'success');
  });
}

// ---------------------------------------------------------------------------
// View event delegation
// ---------------------------------------------------------------------------

async function mutateStationOrder(st, mutate) {
  const wasPlayingStation = player.stationId === st.id;
  const currentId = wasPlayingStation ? getTrack(st.trackIds[player.index])?.id : null;
  const pendingId = wasPlayingStation && player.pendingIndex !== null
    ? getTrack(st.trackIds[player.pendingIndex])?.id
    : null;
  mutate();
  saveState();
  if (wasPlayingStation && currentId) {
    const newIdx = st.trackIds.indexOf(currentId);
    if (newIdx === -1) {
      player.stop();
    } else {
      player.index = newIdx;
      if (pendingId) {
        const newPending = st.trackIds.indexOf(pendingId);
        if (newPending !== -1) player.pendingIndex = newPending;
      }
    }
  }
  renderRail();
  renderView();
}

viewRoot.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const st = selectedStation();

  switch (action) {
    case 'new-station':
      openStationModal(null);
      break;
    case 'select-station': {
      ui.selectedStationId = el.dataset.id;
      state.settings.selectedStationId = el.dataset.id;
      saveState();
      renderRail();
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      break;
    }
    case 'play-station': {
      const id = el.dataset.id;
      if (player.stationId === id) await player.toggle();
      else await player.playStation(id, 0);
      break;
    }
    case 'edit-station':
      openStationModal(el.dataset.id);
      break;
    case 'add-tracks':
      openAddTracksModal(el.dataset.id || st?.id);
      break;
    case 'upload-tracks':
      openUploadModal({ kind: 'track', stationId: el.dataset.station || '' });
      break;
    case 'upload-transitions':
      openUploadModal({ kind: 'transition' });
      break;
    case 'go-maker':
      setView('maker');
      break;
    case 'queue-play': {
      if (!st) break;
      const idx = Number(el.dataset.index);
      if (player.stationId === st.id && player.index === idx) await player.toggle();
      else await player.playStation(st.id, idx);
      break;
    }
    case 'queue-up': {
      if (!st) break;
      const idx = Number(el.dataset.index);
      if (idx <= 0) break;
      await mutateStationOrder(st, () => {
        [st.trackIds[idx - 1], st.trackIds[idx]] = [st.trackIds[idx], st.trackIds[idx - 1]];
      });
      break;
    }
    case 'queue-down': {
      if (!st) break;
      const idx = Number(el.dataset.index);
      if (idx >= st.trackIds.length - 1) break;
      await mutateStationOrder(st, () => {
        [st.trackIds[idx + 1], st.trackIds[idx]] = [st.trackIds[idx], st.trackIds[idx + 1]];
      });
      break;
    }
    case 'queue-remove': {
      if (!st) break;
      const idx = Number(el.dataset.index);
      const trackId = st.trackIds[idx];
      const track = getTrack(trackId);
      if (!trackId) break;
      if (player.stationId === st.id) player.stop();
      removeTrackFromStation(st.id, trackId);
      saveState();
      renderRail();
      renderView();
      toast(`Removed “${track?.title || 'song'}” from ${st.name}.`, 'info');
      break;
    }
    case 'play-track': {
      const id = el.dataset.id;
      if (player.singleTrackId === id) await player.toggle();
      else await player.playSingle(id);
      break;
    }
    case 'edit-track':
      openTrackModal(el.dataset.id);
      break;
    case 'delete-track': {
      const id = el.dataset.id;
      const t = getTrack(id);
      if (!t) break;
      const ok = await confirmDialog({ title: `Delete “${t.title}”?`, message: 'This removes the song from your library and from every station. The audio file stored in this browser is deleted too.', confirmLabel: 'Delete song' });
      if (!ok) break;
      const current = player.stationId ? player._currentTrack() : null;
      if (player.singleTrackId === id || current?.id === id) player.stop();
      if (previewId === id) stopPreview();
      deleteTrack(id);
      renderRail();
      renderView();
      toast(`“${t.title}” deleted.`, 'info');
      break;
    }
    case 'preview-transition':
      await previewTransition(el.dataset.id);
      break;
    case 'edit-transition':
      openTransitionModal(el.dataset.id);
      break;
    case 'delete-transition': {
      const id = el.dataset.id;
      const tr = getTransition(id);
      if (!tr) break;
      const ok = await confirmDialog({ title: `Delete “${tr.name}”?`, message: 'It will be removed from every station that uses it. Songs are not affected.', confirmLabel: 'Delete transition' });
      if (!ok) break;
      if (previewId === id) stopPreview();
      deleteTransition(id);
      renderRail();
      renderView();
      toast(`“${tr.name}” deleted.`, 'info');
      break;
    }
    case 'record-toggle':
      await toggleRecording();
      break;
    default:
      break;
  }
});

viewRoot.addEventListener('change', (e) => {
  const sel = e.target.closest('.queue-transition-select');
  if (!sel) return;
  const st = selectedStation();
  if (!st) return;
  const trackId = sel.dataset.track;
  const val = sel.value;
  if (val === '__default__') delete st.transitions[trackId];
  else st.transitions[trackId] = val;
  saveState();
  const trId = transitionAfter(st, trackId);
  const tr = trId ? getTransition(trId) : null;
  renderView();
  toast(tr ? `After “${getTrack(trackId)?.title || 'this song'}”: ${tr.name}` : `No transition after “${getTrack(trackId)?.title || 'this song'}”.`, 'info');
});

viewRoot.addEventListener('input', (e) => {
  if (e.target.id === 'librarySearch') {
    ui.librarySearch = e.target.value;
    const list = $('#libraryList');
    if (list) list.innerHTML = libraryListHTML();
  }
});

// ---------------------------------------------------------------------------
// Static listeners
// ---------------------------------------------------------------------------

$$('.nav__item').forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));
$('#brandHome').addEventListener('click', () => setView('stations'));
$('#brandHome').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setView('stations'); } });
$('#railNewStation').addEventListener('click', () => openStationModal(null));
$('#railHelpBtn').addEventListener('click', openHelpModal);
$('#quickAdd').addEventListener('click', () => openUploadModal({ kind: 'track', stationId: ui.view === 'stations' ? ui.selectedStationId : '' }));
$('#mobileMenu').addEventListener('click', openSidebar);
$('#mobileScrim').addEventListener('click', closeSidebar);

railStationsEl.addEventListener('click', async (e) => {
  const playBtn = e.target.closest('[data-rail-play]');
  if (playBtn) {
    const id = playBtn.dataset.railPlay;
    if (player.stationId === id) await player.toggle();
    else await player.playStation(id, 0);
    return;
  }
  const main = e.target.closest('[data-rail-station]');
  if (main) {
    ui.selectedStationId = main.dataset.railStation;
    state.settings.selectedStationId = ui.selectedStationId;
    saveState();
    closeSidebar();
    if (ui.view !== 'stations') setView('stations');
    else { renderRail(); renderView(); }
  }
});

$('#playBtn').addEventListener('click', () => player.toggle());
$('#prevBtn').addEventListener('click', () => player.prev());
$('#nextBtn').addEventListener('click', () => player.next());
$('#queueBtn').addEventListener('click', openQueueModal);
$('#volumeSlider').addEventListener('input', (e) => player.setVolume(Number(e.target.value) / 100));

const progressEl = $('#progress');
progressEl.addEventListener('click', (e) => {
  const d = player.getDisplay();
  if (d.status !== 'track') return;
  const rect = progressEl.getBoundingClientRect();
  const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
  player.seek(ratio * d.duration);
});
progressEl.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const d = player.getDisplay();
  if (d.status === 'track') player.seek(d.currentTime + (e.key === 'ArrowRight' ? 5 : -5));
});

modalRoot.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (modalRoot.classList.contains('is-open')) closeModal();
    else closeSidebar();
    return;
  }
  if (e.code === 'Space' && !e.target.closest('input, textarea, select, button, a, [contenteditable="true"]')) {
    e.preventDefault();
    if (ui.view === 'maker' && songMaker.els) {
      if (songMaker.playing) songMaker.stop();
      else songMaker.play();
    } else {
      player.toggle();
    }
  }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function boot() {
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  const hashStation = params.get('station');
  if (hashStation && getStation(hashStation)) {
    ui.selectedStationId = hashStation;
    state.settings.selectedStationId = hashStation;
  }
  if (location.hash === '#maker') ui.view = 'maker';
  if (!selectedStation() && state.stations[0]) ui.selectedStationId = state.stations[0].id;
  updateNav();
  renderRail();
  renderView();
  updatePlayerUI();
}

window.__airwave = { player, songMaker, state, ui };
boot();
