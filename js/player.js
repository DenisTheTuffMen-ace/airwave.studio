import { resolveSrc } from './db.js?v=11';
import { state, saveState, getStation, getTrack, getTransition, transitionAfter, modeAfter, stationCycle, stationClockResolve, writeStationClock } from './store.js?v=11';
import { clamp } from './utils.js?v=11';

// Radio playback engine.
// status: 'idle' | 'track' | 'transition' | 'overlay'
// - transition: the song has stopped, the DJ link plays, then the next song starts.
// - overlay: the DJ link plays over the outro while the song ducks, then the next song starts.

export class RadioPlayer {
  constructor() {
    this.music = new Audio();
    this.music.preload = 'auto';
    this.trans = new Audio();
    this.trans.preload = 'auto';

    this.stationId = null;
    this.singleTrackId = null;
    this.index = 0;
    this.status = 'idle';
    this.playing = false;
    this.transitionId = null;
    this.pendingIndex = null;
    this.overlayTriggered = false;
    this.baseVolume = clamp(Number(state.settings.volume) || 0.82, 0, 1);
    this.loadToken = 0;
    this.fadeTimer = null;
    this._lastClockSync = 0;
    this._clockTimer = null;

    this._clockTimer = setInterval(() => {
      if (this.stationId && this.playing) this._syncClock();
    }, 1000);

    this.onUpdate = () => {};
    this.onTrackChange = () => {};
    this.onBeforePlay = () => {};
    this.onError = () => {};

    this._bind();
  }

  _bind() {
    this.music.addEventListener('timeupdate', () => this._onMusicTime());
    this.music.addEventListener('loadedmetadata', () => this.onUpdate());
    this.music.addEventListener('durationchange', () => this.onUpdate());
    this.music.addEventListener('ended', () => this._onMusicEnded());
    this.music.addEventListener('error', () => {
      if (this.status === 'track' && this.music.getAttribute('src')) {
        this._fail('This song could not be played. The audio file may be missing or in an unsupported format.');
      }
    });

    this.trans.addEventListener('timeupdate', () => {
      if (this.status === 'transition' || this.status === 'overlay') {
        this._syncClockThrottled();
        this.onUpdate();
      }
    });
    this.trans.addEventListener('ended', () => this._onTransEnded());
    this.trans.addEventListener('error', () => {
      if (this.status === 'transition' || this.status === 'overlay') {
        // A broken DJ link should never stop the radio — just move on.
        const target = this.pendingIndex;
        this._stopTrans();
        if (target !== null) this._loadAndPlay(target, true);
      }
    });
  }

  _fail(message) {
    this.onError(message);
    this.pause();
  }

  _currentTrack() {
    if (this.stationId) {
      const st = getStation(this.stationId);
      if (!st) return null;
      return getTrack(st.trackIds[this.index]) || null;
    }
    if (this.singleTrackId) return getTrack(this.singleTrackId) || null;
    return null;
  }

  _trackAt(index) {
    if (this.stationId) {
      const st = getStation(this.stationId);
      if (!st) return null;
      return getTrack(st.trackIds[index]) || null;
    }
    if (this.singleTrackId) return getTrack(this.singleTrackId) || null;
    return null;
  }

  _nextIndex(manual = false) {
    if (this.stationId) {
      const st = getStation(this.stationId);
      if (!st || !st.trackIds.length) return null;
      const len = st.trackIds.length;
      if (this.index + 1 < len) return this.index + 1;
      if (manual || st.loop) return 0;
      return null;
    }
    return null;
  }

  _transitionForCurrent() {
    if (!this.stationId) return null;
    const st = getStation(this.stationId);
    const track = this._currentTrack();
    if (!st || !track) return null;
    const id = transitionAfter(st, track.id);
    return id && getTransition(id) ? id : null;
  }

  // Where we are in the station's continuous loop (seconds from loop start).
  _cyclePos() {
    const st = this.stationId ? getStation(this.stationId) : null;
    if (!st) return 0;
    const { segments } = stationCycle(st);
    const seg = segments.find((s) => s.index === this.index);
    if (!seg) return 0;
    const linkDur = (() => {
      const tr = this.transitionId ? getTransition(this.transitionId) : null;
      return (tr && Number(tr.duration) > 0) ? Number(tr.duration) : 0;
    })();
    if (this.status === 'overlay' || (this.status === 'transition' && seg.overlayLinkDur > 0)) {
      // Link talking over the song's outro: clock stays inside this song's stretch.
      const lt = Number.isFinite(this.trans.currentTime) ? this.trans.currentTime : 0;
      const ld = linkDur || seg.overlayLinkDur || 0;
      const pos = seg.start + Math.max(0, seg.trackDur - ld) + Math.min(lt, ld);
      return Math.min(pos, seg.start + seg.trackDur - 0.01);
    }
    if (this.status === 'transition') {
      const lt = Number.isFinite(this.trans.currentTime) ? this.trans.currentTime : 0;
      return seg.start + seg.trackDur + Math.min(lt, seg.linkDur || 0);
    }
    const t = Number.isFinite(this.music.currentTime) ? this.music.currentTime : 0;
    return seg.start + Math.min(t, seg.trackDur);
  }

  // Save a snapshot of the station's loop position. The station keeps running
  // from that snapshot using real time, whether or not anyone is listening.
  _syncClock() {
    if (!this.stationId || this.status === 'idle') return;
    const st = getStation(this.stationId);
    if (!st) return;
    if (!this.playing && !this.music.currentTime && !this.trans.currentTime) return;
    this._lastClockSync = Date.now();
    writeStationClock(st, this._cyclePos());
  }

  _syncClockThrottled() {
    const now = Date.now();
    if (now - this._lastClockSync >= 900) this._syncClock();
  }

  _setIdle() {
    this.loadToken++;
    this._clearFade();
    this._stopTrans();
    this.music.pause();
    this.music.removeAttribute('src');
    this.music.load();
    this.stationId = null;
    this.singleTrackId = null;
    this.index = 0;
    this.status = 'idle';
    this.playing = false;
    this.transitionId = null;
    this.pendingIndex = null;
    this.overlayTriggered = false;
    this.onTrackChange();
    this.onUpdate();
  }

  // Tune in to a station. Without an explicit index, we join the station where
  // it is right now (its clock has kept running while we were away).
  async playStation(stationId, startIndex = null, { autoplay = true } = {}) {
    const st = getStation(stationId);
    if (!st) return;
    if (!st.trackIds.length) {
      this.onError('Add a song to this station first, then hit play.');
      return;
    }
    if (autoplay) this.onBeforePlay();
    if (this.stationId && this.stationId !== stationId) this._syncClock();
    this.stationId = stationId;
    this.singleTrackId = null;
    state.settings.selectedStationId = stationId;
    saveState();

    const resolved = (startIndex === null || startIndex === undefined)
      ? stationClockResolve(st)
      : { index: clamp(startIndex, 0, st.trackIds.length - 1), offset: 0, inLink: false, linkId: null, linkOffset: 0, nextIndex: null };
    if (!resolved) { this._setIdle(); return; }
    if (resolved.inLink && resolved.linkId) {
      await this._startTransition(resolved.linkId, resolved.nextIndex, autoplay, resolved.linkOffset || 0);
    } else {
      await this._loadAndPlay(resolved.index, autoplay, resolved.offset || 0);
    }
  }

  async playSingle(trackId) {
    const track = getTrack(trackId);
    if (!track) return;
    this.onBeforePlay();
    this.stationId = null;
    this.singleTrackId = trackId;
    this.index = 0;
    await this._loadAndPlay(0, true);
  }

  async _loadAndPlay(index, autoplay = true, startOffset = 0) {
    const token = ++this.loadToken;
    this._clearFade();
    this._stopTrans();
    this.music.pause();
    this.index = index;
    this.status = 'track';
    this.playing = false;
    this.transitionId = null;
    this.pendingIndex = null;
    this.overlayTriggered = false;

    const track = this._currentTrack();
    if (!track) {
      this._setIdle();
      return;
    }

    this.onTrackChange();
    this.onUpdate();

    try {
      const url = await resolveSrc(track.src);
      if (token !== this.loadToken) return;
      this.music.src = url;
      this.music.currentTime = 0;
      this.music.volume = this.baseVolume;
      this.music.load();
      if (startOffset > 0.05) {
        await new Promise((resolve) => {
          if (this.music.readyState >= 1) { resolve(); return; }
          let done = false;
          const finish = () => { if (done) return; done = true; this.music.removeEventListener('loadedmetadata', finish); resolve(); };
          this.music.addEventListener('loadedmetadata', finish);
          setTimeout(finish, 1500);
        });
        if (token !== this.loadToken) return;
        try { this.music.currentTime = startOffset; } catch (_) { /* ignore */ }
      }
      if (autoplay) {
        await this.music.play();
        if (token !== this.loadToken) return;
        this.playing = true;
        this.onUpdate();
        this.onTrackChange();
      }
    } catch (err) {
      if (token !== this.loadToken) return;
      if (err?.name === 'AbortError') return;
      if (err?.name === 'NotAllowedError') {
        this.playing = false;
        this.onUpdate();
        return;
      }
      console.error(err);
      this._fail(err?.message || 'Could not play this song.');
    }
  }

  pause() {
    if (this.status === 'idle') return;
    this._syncClock();
    this.music.pause();
    this.trans.pause();
    this.playing = false;
    this.onUpdate();
    this.onTrackChange();
  }

  async resume() {
    if (this.status === 'idle') return;
    this.onBeforePlay();
    try {
      if (this.status === 'transition' || this.status === 'overlay') {
        await this.trans.play();
      } else {
        await this.music.play();
      }
      this.playing = true;
      this.onUpdate();
      this.onTrackChange();
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.warn(err);
        this.onUpdate();
      }
    }
  }

  async toggle() {
    if (this.status === 'idle') {
      const preferred = getStation(state.settings.selectedStationId);
      const st = preferred && preferred.trackIds.length ? preferred : state.stations.find((s) => s.trackIds.length);
      if (!st) {
        this.onError('Create a station and add a song to start listening.');
        return;
      }
      await this.playStation(st.id);
      return;
    }
    if (this.playing) this.pause();
    else await this.resume();
  }

  async next() {
    if (this.status === 'idle') return this.toggle();
    if (this.stationId) this._syncClock();
    if (!this.stationId) {
      this._setIdle();
      return;
    }
    if (this.status === 'transition' || this.status === 'overlay') {
      const target = this.pendingIndex;
      this._stopTrans();
      this._clearFade();
      if (target !== null) await this._loadAndPlay(target, true);
      return;
    }
    const nextIdx = this._nextIndex(true);
    if (nextIdx === null) {
      this._setIdle();
      return;
    }
    const transId = this._transitionForCurrent();
    if (transId) await this._startTransition(transId, nextIdx);
    else await this._loadAndPlay(nextIdx, true);
  }

  async prev() {
    if (this.status === 'idle') return this.toggle();
    if (this.stationId) this._syncClock();
    if (!this.stationId) {
      this.music.currentTime = 0;
      return;
    }
    const st = getStation(this.stationId);
    if (!st || !st.trackIds.length) return;
    const prevIdx = (this.index - 1 + st.trackIds.length) % st.trackIds.length;
    this._clearFade();
    this._stopTrans();
    await this._loadAndPlay(prevIdx, true);
  }

  async jumpTo(index) {
    if (!this.stationId) return;
    this._syncClock();
    const st = getStation(this.stationId);
    if (!st || index < 0 || index >= st.trackIds.length) return;
    this._clearFade();
    this._stopTrans();
    await this._loadAndPlay(index, true);
  }

  seek(seconds) {
    if (this.status !== 'track') return;
    const d = this.music.duration;
    if (!Number.isFinite(d) || d <= 0) return;
    this.music.currentTime = clamp(seconds, 0, d - 0.05);
    this.onUpdate();
  }

  setVolume(v) {
    this.baseVolume = clamp(Number(v), 0, 1);
    state.settings.volume = this.baseVolume;
    saveState();
    this.trans.volume = this.baseVolume;
    this.music.volume = this.status === 'overlay' ? this.baseVolume * 0.16 : this.baseVolume;
    this.onUpdate();
  }

  stop() {
    if (this.status === 'idle') return;
    if (this.stationId) this._syncClock();
    this._setIdle();
  }

  async _startTransition(transId, nextIdx, autoplay = true, startOffset = 0) {
    const tr = getTransition(transId);
    if (!tr) {
      await this._loadAndPlay(nextIdx, autoplay);
      return;
    }
    const token = ++this.loadToken;
    this._clearFade();
    this.music.pause();
    this.music.volume = this.baseVolume;
    this.status = 'transition';
    this.playing = true;
    this.transitionId = transId;
    this.pendingIndex = nextIdx;
    this.overlayTriggered = false;
    this.onTrackChange();
    this.onUpdate();
    try {
      const url = await resolveSrc(tr.src);
      if (token !== this.loadToken) return;
      this.trans.src = url;
      this.trans.currentTime = 0;
      this.trans.volume = this.baseVolume;
      this.trans.load();
      if (startOffset > 0.05) {
        await new Promise((resolve) => {
          if (this.trans.readyState >= 1) { resolve(); return; }
          let done = false;
          const finish = () => { if (done) return; done = true; this.trans.removeEventListener('loadedmetadata', finish); resolve(); };
          this.trans.addEventListener('loadedmetadata', finish);
          setTimeout(finish, 1500);
        });
        if (token !== this.loadToken) return;
        try { this.trans.currentTime = startOffset; } catch (_) { /* ignore */ }
      }
      await this.trans.play();
      if (token !== this.loadToken) return;
      this.playing = true;
      this.onUpdate();
      this.onTrackChange();
    } catch (err) {
      if (token !== this.loadToken) return;
      console.warn('Transition failed, skipping to next track.', err);
      this.transitionId = null;
      if (nextIdx !== null) await this._loadAndPlay(nextIdx, true);
    }
  }

  async _startOverlay(transId, nextIdx) {
    const tr = getTransition(transId);
    if (!tr) {
      await this._loadAndPlay(nextIdx, true);
      return;
    }
    const token = ++this.loadToken;
    this._clearFade();
    this.status = 'overlay';
    this.playing = true;
    this.transitionId = transId;
    this.pendingIndex = nextIdx;
    this.overlayTriggered = true;
    this.music.volume = this.baseVolume * 0.16;
    this.onTrackChange();
    this.onUpdate();
    try {
      const url = await resolveSrc(tr.src);
      if (token !== this.loadToken) return;
      this.trans.src = url;
      this.trans.currentTime = 0;
      this.trans.volume = this.baseVolume;
      this.trans.load();
      await this.trans.play();
      if (token !== this.loadToken) return;
      this.playing = true;
      this.onUpdate();
      this.onTrackChange();
    } catch (err) {
      if (token !== this.loadToken) return;
      console.warn('Overlay link failed, moving to next track.', err);
      this.music.volume = this.baseVolume;
      this.transitionId = null;
      if (nextIdx !== null) await this._loadAndPlay(nextIdx, true);
    }
  }

  _onMusicTime() {
    if (this.status === 'track' && this.playing && !this.overlayTriggered && this.stationId) {
      const st = getStation(this.stationId);
      const transId = this._transitionForCurrent();
      const nextIdx = this._nextIndex(false);
      const trackForMode = this._currentTrack();
      if (st && trackForMode && modeAfter(st, trackForMode.id) === 'overlay' && transId && nextIdx !== null) {
        const tr = getTransition(transId);
        if (tr) {
          const track = this._currentTrack();
          const songDuration = Number.isFinite(this.music.duration) && this.music.duration > 0
            ? this.music.duration
            : (track?.duration || 0);
          const startAt = Math.max(0, songDuration - tr.duration - 0.15);
          if (this.music.currentTime >= startAt) {
            this._syncClock();
            this._startOverlay(transId, nextIdx);
          }
        }
      }
    }
    if (this.playing) this._syncClockThrottled();
    this.onUpdate();
  }

  _onMusicEnded() {
    if (this.status === 'overlay') return; // let the DJ link finish
    if (this.status !== 'track') return;
    if (this.stationId) this._syncClock();
    const nextIdx = this._nextIndex(false);
    if (nextIdx === null) {
      this._setIdle();
      return;
    }
    const transId = this._transitionForCurrent();
    if (transId) this._startTransition(transId, nextIdx);
    else this._loadAndPlay(nextIdx, true);
  }

  _onTransEnded() {
    if (this.status === 'transition') {
      const target = this.pendingIndex;
      this.transitionId = null;
      if (target !== null) this._loadAndPlay(target, true);
      else this._setIdle();
      return;
    }
    if (this.status === 'overlay') {
      this._finishOverlay();
    }
  }

  _finishOverlay() {
    const target = this.pendingIndex;
    const token = ++this.loadToken;
    this._clearFade();
    this.music.volume = this.baseVolume;
    let steps = 8;
    this.fadeTimer = setInterval(() => {
      if (token !== this.loadToken) {
        clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        return;
      }
      steps--;
      this.music.volume = Math.max(0, this.baseVolume * (steps / 8));
      if (steps <= 0) {
        clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        if (token === this.loadToken && target !== null) this._loadAndPlay(target, true);
      }
    }, 28);
  }

  _clearFade() {
    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  _stopTrans() {
    this.trans.pause();
    try { this.trans.currentTime = 0; } catch (_) { /* ignore */ }
    this.trans.removeAttribute('src');
    this.trans.load();
  }

  getDisplay() {
    const station = this.stationId ? getStation(this.stationId) : null;
    const track = this._currentTrack();
    const transition = this.transitionId ? getTransition(this.transitionId) : null;
    const inLink = this.status === 'transition' || this.status === 'overlay';
    const active = inLink ? this.trans : this.music;
    let currentTime = Number.isFinite(active.currentTime) ? active.currentTime : 0;
    let duration = 0;
    if (inLink) {
      duration = transition?.duration || (Number.isFinite(this.trans.duration) ? this.trans.duration : 0);
    } else {
      duration = (Number.isFinite(this.music.duration) && this.music.duration > 0 ? this.music.duration : 0) || track?.duration || 0;
    }
    let upNext = null;
    if (this.status === 'transition' || this.status === 'overlay') {
      upNext = this.pendingIndex !== null ? this._trackAt(this.pendingIndex) : null;
    } else if (this.status === 'track' && this.stationId) {
      const n = this._nextIndex(false);
      if (n !== null) upNext = this._trackAt(n);
    }
    return {
      status: this.status,
      playing: this.playing,
      station,
      track,
      transition,
      inLink,
      currentTime,
      duration,
      upNext,
      index: this.index,
      single: !station,
      baseVolume: this.baseVolume,
    };
  }
}
