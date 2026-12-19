import { deleteAudio } from './db.js';
import { hashString } from './utils.js';

const STORAGE_KEY = 'airwave_studio_state_v1';

export const THEMES = {
  neon:   { label: 'Neon',   a: '#ff3d8b', b: '#5b4dff', glow: 'rgba(255, 61, 139, .35)' },
  sunroom:{ label: 'Sunroom',a: '#ffb347', b: '#ff5d3a', glow: 'rgba(255, 157, 71, .32)' },
  club:   { label: 'Club',   a: '#1de0c2', b: '#4d6bff', glow: 'rgba(29, 224, 194, .28)' },
  lime:   { label: 'Lime',   a: '#d8ff4f', b: '#2bb673', glow: 'rgba(216, 255, 79, .25)' },
  violet: { label: 'Violet', a: '#b388ff', b: '#ff5ec4', glow: 'rgba(179, 136, 255, .3)' },
  ember:  { label: 'Ember',  a: '#ff7a45', b: '#b21e4b', glow: 'rgba(255, 122, 69, .3)' },
  ocean:  { label: 'Ocean',  a: '#40c9ff', b: '#2758e8', glow: 'rgba(64, 201, 255, .28)' },
};

export const COVER_PALETTES = [
  ['#ff4d9d', '#6a4cff', '#1b103a'],
  ['#ffb347', '#ff5d3a', '#3b150d'],
  ['#1de0c2', '#3b6bff', '#0b1838'],
  ['#d8ff4f', '#2bb673', '#0d2417'],
  ['#b388ff', '#ff5ec4', '#22113d'],
  ['#ff7a45', '#b21e4b', '#310b1a'],
  ['#40c9ff', '#2758e8', '#081633'],
  ['#ffd166', '#8f5bff', '#1a1235'],
];

export function coverForTrack(track) {
  if (track && Number.isInteger(track.cover)) return COVER_PALETTES[track.cover % COVER_PALETTES.length];
  const h = hashString(track?.id || track?.title || 'x');
  return COVER_PALETTES[h % COVER_PALETTES.length];
}

export function coverForStation(station) {
  const t = THEMES[station?.theme] || THEMES.neon;
  return [t.a, t.b, '#0d0f16'];
}

const SEED = {
  version: 1,
  brand: { name: 'Airwave' },
  stations: [
    {
      id: 'st-night', name: 'Night Drive', theme: 'neon',
      description: 'Synthwave for empty highways and city lights. Windows down, volume up.',
      trackIds: ['tr-midnight-coast', 'tr-neon-skyline'],
      transitions: { 'tr-midnight-coast': 'ts-night-next', 'tr-neon-skyline': 'ts-night-id' },
      defaultTransitionId: 'ts-night-id', transitionMode: 'overlay', loop: true,
    },
    {
      id: 'st-sunroom', name: 'Sunroom FM', theme: 'sunroom',
      description: 'Slow mornings, warm coffee and golden-hour soul. Take your time.',
      trackIds: ['tr-golden-hour', 'tr-slow-sunday'],
      transitions: { 'tr-golden-hour': 'ts-sunroom-next', 'tr-slow-sunday': 'ts-sunroom-id' },
      defaultTransitionId: 'ts-sunroom-id', transitionMode: 'between', loop: true,
    },
    {
      id: 'st-club', name: 'Club Pulse', theme: 'club',
      description: 'Four-on-the-floor energy for late nights and long weekends.',
      trackIds: ['tr-after-hours', 'tr-lights-low'],
      transitions: { 'tr-after-hours': 'ts-club-next', 'tr-lights-low': 'ts-club-id' },
      defaultTransitionId: 'ts-club-id', transitionMode: 'overlay', loop: true,
    },
  ],
  tracks: [
    { id: 'tr-midnight-coast', title: 'Midnight Coast', artist: 'Airwave Demo', genre: 'Synthwave', duration: 31.35, src: { kind: 'url', url: 'demo/audio/midnight-coast.mp3' }, cover: 0, createdAt: 1 },
    { id: 'tr-neon-skyline', title: 'Neon Skyline', artist: 'Airwave Demo', genre: 'Synthwave', duration: 28.26, src: { kind: 'url', url: 'demo/audio/neon-skyline.mp3' }, cover: 4, createdAt: 2 },
    { id: 'tr-golden-hour', title: 'Golden Hour', artist: 'Airwave Demo', genre: 'Chill', duration: 23.88, src: { kind: 'url', url: 'demo/audio/golden-hour.mp3' }, cover: 1, createdAt: 3 },
    { id: 'tr-slow-sunday', title: 'Slow Sunday', artist: 'Airwave Demo', genre: 'Lo-fi', duration: 27.45, src: { kind: 'url', url: 'demo/audio/slow-sunday.mp3' }, cover: 3, createdAt: 4 },
    { id: 'tr-after-hours', title: 'After Hours', artist: 'Airwave Demo', genre: 'House', duration: 25.76, src: { kind: 'url', url: 'demo/audio/after-hours.mp3' }, cover: 2, createdAt: 5 },
    { id: 'tr-lights-low', title: 'Lights Low', artist: 'Airwave Demo', genre: 'House', duration: 26.54, src: { kind: 'url', url: 'demo/audio/lights-low.mp3' }, cover: 6, createdAt: 6 },
  ],
  transitions: [
    { id: 'ts-night-id', name: 'Night Drive — Station ID', duration: 10.45, src: { kind: 'url', url: 'demo/audio/transition-night-id.mp3' }, createdAt: 1 },
    { id: 'ts-night-next', name: 'Neon Skyline — Intro Link', duration: 8.02, src: { kind: 'url', url: 'demo/audio/transition-night-next.mp3' }, createdAt: 2 },
    { id: 'ts-sunroom-id', name: 'Sunroom FM — Station ID', duration: 12.15, src: { kind: 'url', url: 'demo/audio/transition-sunroom-id.mp3' }, createdAt: 3 },
    { id: 'ts-sunroom-next', name: 'Slow Sunday — Intro Link', duration: 9.25, src: { kind: 'url', url: 'demo/audio/transition-sunroom-link.mp3' }, createdAt: 4 },
    { id: 'ts-club-id', name: 'Club Pulse — Station ID', duration: 6.82, src: { kind: 'url', url: 'demo/audio/transition-club-id.mp3' }, createdAt: 5 },
    { id: 'ts-club-next', name: 'After Hours — Intro Link', duration: 5.36, src: { kind: 'url', url: 'demo/audio/transition-club-next.mp3' }, createdAt: 6 },
  ],
  settings: { volume: 0.82, selectedStationId: 'st-night' },
};

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function freshDemoState() {
  return clone(SEED);
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return freshDemoState();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return freshDemoState();
    const base = freshDemoState();
    const state = {
      version: 1,
      brand: { ...base.brand, ...(parsed.brand || {}) },
      stations: Array.isArray(parsed.stations) ? parsed.stations : base.stations,
      tracks: Array.isArray(parsed.tracks) ? parsed.tracks : base.tracks,
      transitions: Array.isArray(parsed.transitions) ? parsed.transitions : base.transitions,
      settings: { ...base.settings, ...(parsed.settings || {}) },
    };
    // Defensive cleanup for hand-edited or older data.
    state.stations.forEach((s) => {
      s.trackIds = Array.isArray(s.trackIds) ? s.trackIds : [];
      s.transitions = s.transitions && typeof s.transitions === 'object' ? s.transitions : {};
      s.transitionMode = s.transitionMode === 'between' ? 'between' : 'overlay';
      s.loop = s.loop !== false;
      if (!THEMES[s.theme]) s.theme = 'neon';
    });
    return state;
  } catch (err) {
    console.warn('Could not load saved state; starting from demo.', err);
    return freshDemoState();
  }
}

export const state = loadState();

let saveTimer = null;
export function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('Could not save state to localStorage.', err);
    }
  }, 80);
}

export function getStation(id) {
  return state.stations.find((s) => s.id === id) || null;
}
export function getTrack(id) {
  return state.tracks.find((t) => t.id === id) || null;
}
export function getTransition(id) {
  return state.transitions.find((t) => t.id === id) || null;
}

export function stationsContaining(trackId) {
  return state.stations.filter((s) => s.trackIds.includes(trackId));
}

export function stationForTrack(trackId) {
  return state.stations.find((s) => s.trackIds.includes(trackId)) || null;
}

export function addTrackToStation(stationId, trackId) {
  const st = getStation(stationId);
  if (!st || !getTrack(trackId)) return false;
  if (!st.trackIds.includes(trackId)) st.trackIds.push(trackId);
  return true;
}

export function removeTrackFromStation(stationId, trackId) {
  const st = getStation(stationId);
  if (!st) return;
  st.trackIds = st.trackIds.filter((id) => id !== trackId);
  delete st.transitions[trackId];
}

export function deleteTrack(trackId) {
  const track = getTrack(trackId);
  if (!track) return;
  state.tracks = state.tracks.filter((t) => t.id !== trackId);
  state.stations.forEach((s) => {
    s.trackIds = s.trackIds.filter((id) => id !== trackId);
    delete s.transitions[trackId];
  });
  if (track.src?.kind === 'idb') deleteAudio(track.src.key);
  saveState();
}

export function deleteTransition(transId) {
  const tr = getTransition(transId);
  if (!tr) return;
  state.transitions = state.transitions.filter((t) => t.id !== transId);
  state.stations.forEach((s) => {
    if (s.defaultTransitionId === transId) s.defaultTransitionId = null;
    Object.keys(s.transitions).forEach((trackId) => {
      if (s.transitions[trackId] === transId) delete s.transitions[trackId];
    });
  });
  if (tr.src?.kind === 'idb') deleteAudio(tr.src.key);
  saveState();
}

export function deleteStation(stationId) {
  state.stations = state.stations.filter((s) => s.id !== stationId);
  if (state.settings.selectedStationId === stationId) {
    state.settings.selectedStationId = state.stations[0]?.id || null;
  }
  saveState();
}

export function stationDuration(stationId) {
  const st = getStation(stationId);
  if (!st) return 0;
  return st.trackIds.reduce((sum, id) => sum + (getTrack(id)?.duration || 0), 0);
}

export function transitionAfter(station, trackId) {
  if (!station) return null;
  // An explicit empty string means "no transition after this track" and must not fall back to the default.
  if (station.transitions && Object.prototype.hasOwnProperty.call(station.transitions, trackId)) {
    return station.transitions[trackId] || null;
  }
  return station.defaultTransitionId || null;
}

export function resetToDemo() {
  const fresh = freshDemoState();
  state.brand = fresh.brand;
  state.stations = fresh.stations;
  state.tracks = fresh.tracks;
  state.transitions = fresh.transitions;
  state.settings = { ...state.settings, selectedStationId: fresh.stations[0].id };
  saveState();
}
