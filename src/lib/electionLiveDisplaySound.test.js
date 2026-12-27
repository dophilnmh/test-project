import assert from 'node:assert/strict';
import { it } from 'node:test';
import { LIVE_BEEP_INTERVAL_MS, startLiveDisplaySound } from './electionLiveDisplaySound.js';

it('plays once per minute until the latest end time and clears the timer on stop', async (t) => {
  let tick;
  let cleared;
  let sounds = 0;
  let pauses = 0;
  let now = Date.parse('2027-01-01T10:00:00Z');
  let end = '2027-01-01T10:02:00Z';
  const statuses = [];
  t.mock.method(globalThis, 'setInterval', (callback, delay) => {
    tick = callback;
    assert.equal(delay, 60_000);
    assert.equal(delay, LIVE_BEEP_INTERVAL_MS);
    return 17;
  });
  t.mock.method(globalThis, 'clearInterval', (id) => { cleared = id; });
  const audio = {
    currentTime: 5,
    async play() { sounds += 1; },
    pause() { pauses += 1; },
  };
  const sound = startLiveDisplaySound(audio, () => end, () => now, (status) => statuses.push(status));
  assert.equal(sounds, 0);
  now += 60_000;
  await tick();
  assert.equal(sounds, 1);
  assert.equal(audio.currentTime, 0);
  end = '2027-01-01T10:03:00Z';
  now += 60_000;
  await tick();
  assert.equal(sounds, 2);
  now += 60_000;
  await tick();
  assert.equal(sounds, 2);
  sound.stop();
  assert.equal(cleared, 17);
  assert.equal(pauses, 1);
  await tick();
  assert.equal(sounds, 2);
  assert.deepEqual(statuses, ['enabled', 'enabled']);
});

it('offers a user-gesture retry when autoplay is blocked', async (t) => {
  let tick;
  let blocked = true;
  const statuses = [];
  t.mock.method(globalThis, 'setInterval', (callback) => { tick = callback; return 1; });
  t.mock.method(globalThis, 'clearInterval', () => {});
  t.mock.method(console, 'error', () => {});
  const audio = {
    currentTime: 0,
    async play() {
      if (blocked) throw Object.assign(new Error('Autoplay blocked'), { name: 'NotAllowedError' });
    },
    pause() {},
  };
  const sound = startLiveDisplaySound(audio, () => null, Date.now, (status) => statuses.push(status));
  await tick();
  blocked = false;
  await sound.enable();
  assert.deepEqual(statuses, ['blocked', 'enabled']);
  sound.stop();
});

it('stops playback if the election pauses while a play request is pending', async (t) => {
  let tick;
  let resolvePlay;
  let pauses = 0;
  const statuses = [];
  t.mock.method(globalThis, 'setInterval', (callback) => { tick = callback; return 1; });
  t.mock.method(globalThis, 'clearInterval', () => {});
  const audio = {
    currentTime: 0,
    play: () => new Promise((resolve) => { resolvePlay = resolve; }),
    pause() { pauses += 1; },
  };
  const sound = startLiveDisplaySound(audio, () => null, Date.now, (status) => statuses.push(status));
  const pending = tick();
  sound.stop();
  resolvePlay();
  await pending;
  assert.equal(pauses, 2);
  assert.deepEqual(statuses, []);
});
