import assert from 'node:assert/strict';
import test from 'node:test';
import { getDeviceLocation } from './deviceLocation.js';

test('returns device coordinates for the login request', async () => {
  const result = await getDeviceLocation({
    getCurrentPosition(success) {
      success({ coords: { latitude: -0.09, longitude: 34.77, accuracy: 20 } });
    },
  });
  assert.deepEqual(result, { latitude: '-0.09', longitude: '34.77', accuracy: '20' });
});

test('continues without location when permission is denied or unavailable', async () => {
  assert.equal(await getDeviceLocation(null), null);
  assert.equal(
    await getDeviceLocation({ getCurrentPosition: (_, error) => error() }),
    null
  );
});

test('continues when the location prompt is not answered', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const result = getDeviceLocation({ getCurrentPosition() {} });
  t.mock.timers.tick(8000);
  assert.equal(await result, null);
});
