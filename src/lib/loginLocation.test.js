import assert from 'node:assert/strict';
import test from 'node:test';
import { getLoginLocation } from './loginLocation.js';

test('formats device-reported coordinates and accuracy', () => {
  assert.equal(
    getLoginLocation({ latitude: '-0.091702', longitude: '34.767956', accuracy: '25.3' }),
    'Device-reported: -0.09170, 34.76796 (accuracy ±26 m)'
  );
  assert.equal(
    getLoginLocation({ latitude: '0', longitude: '0', accuracy: '0' }),
    'Device-reported: 0.00000, 0.00000 (accuracy ±0 m)'
  );
});

test('does not substitute an IP city when device location is unavailable or invalid', () => {
  for (const credentials of [
    undefined,
    { latitude: '', longitude: '34', accuracy: '5' },
    { latitude: '91', longitude: '34', accuracy: '5' },
    { latitude: '0', longitude: '181', accuracy: '5' },
    { latitude: '0', longitude: '34', accuracy: '-1' },
    { latitude: 'NaN', longitude: '34', accuracy: '5' },
    { latitude: '0', longitude: '34', accuracy: 'Infinity' },
  ]) {
    assert.equal(getLoginLocation(credentials), 'Unavailable');
  }
});
