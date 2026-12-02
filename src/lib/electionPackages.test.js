import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  normalizeElectionPackage,
  priceElectionPackage,
} from './electionPackages.js';

describe('election package pricing', () => {
  it('calculates and rounds a hosting price from the request estimates', () => {
    assert.equal(
      priceElectionPackage(
        {
          basePrice: 500,
          candidateUnitPrice: 20,
          voterUnitPrice: 0.5,
        },
        4,
        101
      ),
      631
    );
  });

  it('rejects invalid limits and prices', () => {
    assert.match(
      normalizeElectionPackage({
        name: 'Basic',
        category: 'general',
        candidateLimit: 0,
        voterLimit: 100,
        basePrice: -1,
      }).error,
      /positive candidate and voter limits/
    );
  });
});
