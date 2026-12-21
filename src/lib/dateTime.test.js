import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatEastAfricaDate,
  formatEastAfricaDateTime,
  parseDateTime,
  toEastAfricaDateTimeLocal,
} from './dateTime.js';

describe('East Africa election time', () => {
  it('interprets an unzoned schedule in EAT and preserves explicit offsets', () => {
    assert.equal(parseDateTime('2027-01-10T09:30').toISOString(), '2027-01-10T06:30:00.000Z');
    assert.equal(parseDateTime('2027-01-10T09:30:00Z').toISOString(), '2027-01-10T09:30:00.000Z');
    assert.equal(parseDateTime('2027-01-10T09:30:00+05:00').toISOString(), '2027-01-10T04:30:00.000Z');
  });

  it('round-trips stored instants and formats dates across midnight in EAT', () => {
    const instant = '2027-01-09T22:30:00.000Z';
    const input = toEastAfricaDateTimeLocal(instant);
    assert.equal(input, '2027-01-10T01:30');
    assert.equal(parseDateTime(input).toISOString(), instant);
    assert.equal(formatEastAfricaDateTime(instant), '10/01/2027, 01:30:00 EAT');
    assert.equal(formatEastAfricaDate(instant), '10/01/2027');
  });

  it('handles invalid and missing dates explicitly', () => {
    assert.equal(parseDateTime('invalid'), null);
    assert.equal(toEastAfricaDateTimeLocal(''), '');
    assert.equal(formatEastAfricaDateTime('invalid'), 'Date unavailable');
  });
});
