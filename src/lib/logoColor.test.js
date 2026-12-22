import assert from 'node:assert/strict';
import { it } from 'node:test';
import { dominantLogoColor } from './logoColor.js';

it('ignores white and transparent backgrounds when finding a logo colour', () => {
  assert.equal(dominantLogoColor(new Uint8ClampedArray([
    255, 255, 255, 255, 255, 255, 255, 0,
    0, 170, 20, 255, 0, 170, 20, 255, 180, 0, 0, 255,
  ])), '#00aa14');
});

it('reports when no usable logo pixels are available', () => {
  assert.equal(dominantLogoColor(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 0])), null);
});
