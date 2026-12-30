// Makes this Mac a device in Spotify's list. Everything it knows it tells the app (Sources/Speaker.swift); the app asks
// for keys through window.speaker. The sign-in's short-lived token is asked for each time and never kept here.
'use strict';
(() => {
  const post = (t, v = {}) => window.webkit.messageHandlers.speaker.postMessage({ t, ...v });
  const waiting = [];
  let player = null, shown = false, nth = 0;

  /** What plays here, or that the music went to another device. */
  async function tell(s) {
    const mine = ++nth;
    if (!s) { if (shown) { shown = false; post('gone'); } return; }
    const k = s.track_window?.current_track;
    if (!k) return;
    shown = true;
    const at = Date.now();
    const volume = await player.getVolume().catch(() => null);
    if (mine !== nth) return;     // something newer was said while the volume was asked
    const pics = (k.album?.images ?? []).filter((i) => typeof i.url === 'string').sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
    post('state', {
      track: k.id ?? k.uri ?? k.name ?? '', title: k.name ?? '', artist: (k.artists ?? []).map((a) => a.name).filter(Boolean).join(', '),
      album: k.album?.name ?? '', cover: pics[0]?.url ?? '', paused: !!s.paused, position: s.position / 1000, duration: s.duration / 1000, at,
      canSeek: !s.disallows?.seeking, volume,
    });
  }

  /** Asked for, not announced: dropped when something newer was said meanwhile. */
  async function ask() {
    const was = nth, s = await player.getCurrentState();
    if (was === nth) await tell(s);
  }

  window.onSpotifyWebPlaybackSDKReady = () => {
    player = new Spotify.Player({
      name: 'Samara Player', volume: window.speakerVolume ?? 0.5,
      getOAuthToken: (cb) => { waiting.push(cb); post('token'); },
    });
    player.addListener('ready', (d) => post('ready', { id: d.device_id }));
    player.addListener('not_ready', () => post('notready'));
    for (const e of ['initialization_error', 'authentication_error', 'account_error', 'playback_error']) player.addListener(e, (x) => post('error', { kind: e, words: String(x?.message ?? '') }));
    player.addListener('autoplay_failed', () => post('error', { kind: 'autoplay_failed', words: '' }));
    player.addListener('player_state_changed', tell);
    player.connect().then((ok) => { if (!ok) post('notready'); }, () => post('notready'));
  };

  window.speaker = Object.freeze({
    token: (t) => { for (const cb of waiting.splice(0)) cb(t); },
    key: async (op, v) => {
      if (!player) return;
      if (op === 'toggle') await player.togglePlay();
      else if (op === 'play') await player.resume();
      else if (op === 'pause') await player.pause();
      else if (op === 'next') await player.nextTrack();
      else if (op === 'prev') await player.previousTrack();
      else if (op === 'seek') await player.seek(v * 1000);
      else if (op === 'volume') await player.setVolume(v);
      // the volume has no event of its own
      if (op === 'volume') await ask();
    },
    look: async () => { if (player && shown) await ask(); },
  });
})();
