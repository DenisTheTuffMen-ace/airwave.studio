import { deleteAudio } from './db.js?v=11';
import { hashString } from './utils.js?v=11';

const STORAGE_KEY = 'airwave_studio_state_v2';

export const THEMES = {
  ember:  { label: 'Ember',  a: '#ff6a3d', b: '#b3174d', glow: 'rgba(255, 106, 61, .32)' },
  ocean:  { label: 'Ocean',  a: '#38c6ff', b: '#2c5cf0', glow: 'rgba(56, 198, 255, .3)' },
  neon:   { label: 'Neon',   a: '#ff3d8b', b: '#5b4dff', glow: 'rgba(255, 61, 139, .32)' },
  sunroom:{ label: 'Sunroom',a: '#ffb347', b: '#ff5d3a', glow: 'rgba(255, 157, 71, .3)' },
  club:   { label: 'Club',   a: '#1de0c2', b: '#4d6bff', glow: 'rgba(29, 224, 194, .26)' },
  lime:   { label: 'Lime',   a: '#d8ff4f', b: '#2bb673', glow: 'rgba(216, 255, 79, .24)' },
  violet: { label: 'Violet', a: '#b388ff', b: '#ff5ec4', glow: 'rgba(179, 136, 255, .28)' },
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
  const t = THEMES[station?.theme] || THEMES.ember;
  return [t.a, t.b, '#0b0d12'];
}

const SEED = {
  version: 2,
  brand: { name: 'Airwave' },
  stations: [
    {
      id: 'st-dmenace', name: 'DMENACE', theme: 'ember',
      description: 'Late-night energy. Heavy bass, sharp synths and zero skips.',
      trackIds: ['tr-midnight-coast', 'tr-neon-skyline', 'tr-after-hours', 'tr-lights-low'],
      transitions: {
        'tr-midnight-coast': 'ts-dmenace-neon',
        'tr-neon-skyline': 'ts-dmenace-after',
        'tr-after-hours': 'ts-dmenace-lights',
        'tr-lights-low': 'ts-dmenace-id',
      },
      transitionModes: {},
      defaultTransitionId: 'ts-dmenace-id', transitionMode: 'overlay', loop: true,
    },
    {
      id: 'st-dkids', name: 'DKIDS', theme: 'ocean',
      description: 'Bright, playful and made for big imaginations. Fun songs for kids of all ages.',
      trackIds: ['tr-golden-hour', 'tr-slow-sunday'],
      transitions: {
        'tr-golden-hour': 'ts-dkids-sunday',
        'tr-slow-sunday': 'ts-dkids-id',
      },
      transitionModes: {},
      defaultTransitionId: 'ts-dkids-id', transitionMode: 'between', loop: true,
    },
  ],
  tracks: [
    { id: 'tr-midnight-coast', title: 'Midnight Coast', artist: 'Airwave Demo', genre: 'Synthwave', duration: 31.35, src: { kind: 'url', url: 'demo/audio/midnight-coast.mp3' }, cover: 0, createdAt: 1 },
    { id: 'tr-neon-skyline', title: 'Neon Skyline', artist: 'Airwave Demo', genre: 'Synthwave', duration: 28.26, src: { kind: 'url', url: 'demo/audio/neon-skyline.mp3' }, cover: 4, createdAt: 2 },
    { id: 'tr-after-hours', title: 'After Hours', artist: 'Airwave Demo', genre: 'House', duration: 25.76, src: { kind: 'url', url: 'demo/audio/after-hours.mp3' }, cover: 2, createdAt: 3 },
    { id: 'tr-lights-low', title: 'Lights Low', artist: 'Airwave Demo', genre: 'House', duration: 26.54, src: { kind: 'url', url: 'demo/audio/lights-low.mp3' }, cover: 6, createdAt: 4 },
    { id: 'tr-golden-hour', title: 'Golden Hour', artist: 'Airwave Demo', genre: 'Chill', duration: 23.88, src: { kind: 'url', url: 'demo/audio/golden-hour.mp3' }, cover: 1, createdAt: 5 },
    { id: 'tr-slow-sunday', title: 'Slow Sunday', artist: 'Airwave Demo', genre: 'Lo-fi', duration: 27.45, src: { kind: 'url', url: 'demo/audio/slow-sunday.mp3' }, cover: 3, createdAt: 6 },
  ],
  transitions: [
    { id: 'ts-dmenace-id', name: 'DMENACE — Station ID', duration: 6.66, src: { kind: 'url', url: 'demo/audio/link-dmenace-id.mp3' }, createdAt: 1 },
    { id: 'ts-dmenace-neon', name: 'Into Neon Skyline', duration: 7.42, src: { kind: 'url', url: 'demo/audio/link-dmenace-neon.mp3' }, createdAt: 2 },
    { id: 'ts-dmenace-after', name: 'Into After Hours', duration: 6.97, src: { kind: 'url', url: 'demo/audio/link-dmenace-after.mp3' }, createdAt: 3 },
    { id: 'ts-dmenace-lights', name: 'Into Lights Low', duration: 6.90, src: { kind: 'url', url: 'demo/audio/link-dmenace-lights.mp3' }, createdAt: 4 },
    { id: 'ts-dkids-id', name: 'DKIDS — Station ID', duration: 8.23, src: { kind: 'url', url: 'demo/audio/link-dkids-id.mp3' }, createdAt: 5 },
    { id: 'ts-dkids-sunday', name: 'Into Slow Sunday', duration: 7.52, src: { kind: 'url', url: 'demo/audio/link-dkids-sunday.mp3' }, createdAt: 6 },
  ],
  settings: { volume: 0.82, selectedStationId: 'st-dmenace' },
};

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function freshDemoState() {
  return clone(SEED);
}

function normaliseStation(s) {
  const st = s && typeof s === 'object' ? s : {};
  st.trackIds = Array.isArray(st.trackIds) ? st.trackIds : [];
  st.transitions = st.transitions && typeof st.transitions === 'object' ? st.transitions : {};
  st.transitionModes = st.transitionModes && typeof st.transitionModes === 'object' ? st.transitionModes : {};
  st.transitionMode = st.transitionMode === 'between' ? 'between' : 'overlay';
  st.loop = st.loop !== false;
  if (!THEMES[st.theme]) st.theme = 'ember';
  if (!st.id) st.id = `st-${Math.random().toString(36).slice(2, 8)}`;
  if (!st.name) st.name = 'Untitled station';
  return st;
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return freshDemoState();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return freshDemoState();
    const base = freshDemoState();
    const state = {
      version: 2,
      brand: { ...base.brand, ...(parsed.brand || {}) },
      stations: Array.isArray(parsed.stations) ? parsed.stations.map(normaliseStation) : base.stations,
      tracks: Array.isArray(parsed.tracks) ? parsed.tracks : base.tracks,
      transitions: Array.isArray(parsed.transitions) ? parsed.transitions : base.transitions,
      settings: { ...base.settings, ...(parsed.settings || {}) },
    };
    return state;
  } catch (err) {
    console.warn('Could not load saved state; starting from the built-in stations.', err);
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
  delete st.transitionModes[trackId];
}

export function deleteTrack(trackId) {
  const track = getTrack(trackId);
  if (!track) return;
  state.tracks = state.tracks.filter((t) => t.id !== trackId);
  state.stations.forEach((s) => {
    s.trackIds = s.trackIds.filter((id) => id !== trackId);
    delete s.transitions[trackId];
    delete s.transitionModes[trackId];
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

// Which DJ link plays after this song? Explicit per-song choice wins, including
// an explicit "none" (stored as an empty string), then the station default.
export function transitionAfter(station, trackId) {
  if (!station) return null;
  if (station.transitions && Object.prototype.hasOwnProperty.call(station.transitions, trackId)) {
    return station.transitions[trackId] || null;
  }
  return station.defaultTransitionId || null;
}

// Handover style for this song: a per-song override, otherwise the station mode.
export function modeAfter(station, trackId) {
  const override = station?.transitionModes?.[trackId];
  if (override === 'overlay' || override === 'between') return override;
  return station?.transitionMode === 'between' ? 'between' : 'overlay';
}

export function setSongTransition(station, trackId, transitionId, mode = 'default') {
  if (!station) return;
  if (transitionId === '__default__') delete station.transitions[trackId];
  else station.transitions[trackId] = transitionId || '';
  if (mode === 'overlay' || mode === 'between') station.transitionModes[trackId] = mode;
  else delete station.transitionModes[trackId];
  saveState();
}

// ---------------------------------------------------------------------------
// Station clock — every station is a continuous broadcast that keeps running
// even while nobody is listening. Each station stores a snapshot { pos, at }
// of where it was in its loop; the live position is that snapshot plus the
// real time elapsed since. Tuning back in resumes mid-song where the station
// would actually be right now.
// ---------------------------------------------------------------------------

export function stationCycle(station) {
  const segments = [];
  let cursor = 0;
  if (!station) return { segments, total: 0 };
  station.trackIds.forEach((trackId, index) => {
    const track = getTrack(trackId);
    if (!track) return;
    const T = Number(track.duration) > 0 ? Number(track.duration) : 30;
    const trId = transitionAfter(station, trackId);
    const tr = trId ? getTransition(trId) : null;
    const mode = modeAfter(station, trackId);
    const linkDurRaw = tr ? (Number(tr.duration) > 0 ? Number(tr.duration) : 0) : 0;
    const linkBetween = !!(tr && mode === 'between');
    const duration = linkBetween ? T + linkDurRaw : T;
    segments.push({
      index, trackId, start: cursor, trackDur: T,
      linkId: tr ? tr.id : null, linkDur: linkBetween ? linkDurRaw : 0,
      overlayLinkDur: (!linkBetween && tr) ? linkDurRaw : 0,
      linkBetween, mode, duration,
    });
    cursor += duration;
  });
  return { segments, total: cursor };
}

export function stationVirtualPos(station, now = Date.now()) {
  const { total } = stationCycle(station);
  if (total <= 0) return 0;
  const clock = station.clock;
  if (!clock || !Number.isFinite(clock.pos)) return 0;
  const elapsed = Math.max(0, (now - (Number(clock.at) || now)) / 1000);
  let pos = clock.pos + elapsed;
  if (station.loop === false) pos = Math.min(pos, total - 0.05);
  else pos = ((pos % total) + total) % total;
  return pos;
}

// Turn the station's live position into "which song, and how far into it".
export function stationClockResolve(station, now = Date.now()) {
  const { segments } = stationCycle(station);
  if (!segments.length) return null;
  const pos = stationVirtualPos(station, now);
  for (const seg of segments) {
    if (pos < seg.start + seg.duration) {
      const within = pos - seg.start;
      const nextSeg = segments[seg.index + 1] || (station.loop !== false ? segments[0] : null);
      const nextIndex = nextSeg ? nextSeg.index : null;
      // Between-songs link: it occupies its own stretch after the song ends.
      if (seg.linkBetween && within >= seg.trackDur) {
        return {
          index: seg.index, offset: seg.trackDur, inLink: true, overlay: false, linkId: seg.linkId,
          linkOffset: within - seg.trackDur, nextIndex,
        };
      }
      // Overlay link: it starts over the tail of the song. Tuning in during that
      // tail joins the DJ link at the right point, just like a real station.
      if (!seg.linkBetween && seg.overlayLinkDur > 0 && within >= Math.max(0, seg.trackDur - seg.overlayLinkDur - 0.15)) {
        return {
          index: seg.index, offset: seg.trackDur, inLink: true, overlay: true, linkId: seg.linkId,
          linkOffset: Math.max(0, Math.min(within - (seg.trackDur - seg.overlayLinkDur), seg.overlayLinkDur)), nextIndex,
        };
      }
      return { index: seg.index, offset: Math.min(within, Math.max(0, seg.trackDur - 0.05)), inLink: false, overlay: false, linkId: null, linkOffset: 0, nextIndex: null };
    }
  }
  const last = segments[segments.length - 1];
  return { index: last.index, offset: 0, inLink: false, linkId: null, linkOffset: 0, nextIndex: null };
}

export function writeStationClock(station, pos) {
  if (!station) return;
  const { total } = stationCycle(station);
  let p = Number.isFinite(pos) ? pos : 0;
  if (total > 0) p = ((p % total) + total) % total;
  station.clock = { pos: p, at: Date.now() };
  saveState();
}
