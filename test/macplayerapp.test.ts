// Samara Player (macplayer/): on the Mac, Samara opens its own small app as the music player once it is installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { findPlayerApp, PLAYER_APP } from '../src/macplayerapp.ts';

test('Samara Player is found in ~/Applications first, then /Applications, else not at all', () => {
  const home = '/Users/someone';
  const mine = path.join(home, 'Applications', PLAYER_APP), shared = path.join('/Applications', PLAYER_APP);
  assert.equal(findPlayerApp(home, (p) => p === mine || p === shared), mine);
  assert.equal(findPlayerApp(home, (p) => p === shared), shared);
  assert.equal(findPlayerApp(home, () => false), null);
});
