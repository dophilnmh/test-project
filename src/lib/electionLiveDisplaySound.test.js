import assert from 'node:assert/strict';
import { afterEach, it, mock } from 'node:test';
import { LIVE_BEEP_INTERVAL_MS, startLiveDisplaySound } from './electionLiveDisplaySound.js';

afterEach(() => mock.restoreAll());

it('plays softly every minute only while enabled and before the latest end time', async () => {
  let tick;
  let interval;
  let cleared;
  let sounds = 0;
  const levels = [];
  const statuses = [];
  let now = Date.parse('2027-01-01T10:00:00Z');
  let end = '2027-01-01T10:02:00Z';
  mock.method(globalThis, 'setInterval', (callback, delay) => {
    tick = callback;
    interval = delay;
    return 17;
  });
  mock.method(globalThis, 'clearInterval', (id) => { cleared = id; });
  const audio = {
    state: 'suspended',
    currentTime: 1,
    destination: {},
    async resume() { this.state = 'running'; this.onstatechange(); },
    async close() { this.state = 'closed'; },
    createOscillator() {
      return {
        frequency: { setValueAtTime() {} },
        connect() {}, disconnect() {},
        start() { sounds += 1; }, stop() {},
      };
    },
    createGain() {
      return {
        gain: {
          setValueAtTime(value) { levels.push(value); },
          linearRampToValueAtTime(value) { levels.push(value); },
        },
        connect() {}, disconnect() {},
      };
    },
  };
  const sound = startLiveDisplaySound(audio, () => end, () => now, (status) => statuses.push(status));
  assert.equal(interval, LIVE_BEEP_INTERVAL_MS);
  assert.equal(interval, 60_000);
  tick();
  assert.equal(sounds, 0);
  await sound.enable();
  now += 60_000;
  tick();
  assert.equal(sounds, 1);
  assert.equal(Math.max(...levels), 0.025);
  end = '2027-01-01T10:03:00Z';
  now += 60_000;
  tick();
  assert.equal(sounds, 2);
  now += 60_000;
  tick();
  assert.equal(sounds, 2);
  await sound.stop();
  assert.equal(cleared, 17);
  tick();
  assert.equal(sounds, 2);
  assert.equal(audio.state, 'closed');
  assert.deepEqual(statuses, ['blocked', 'enabled', 'enabled']);
});
