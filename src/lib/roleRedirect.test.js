import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getElectionDestination } from './roleRedirect.js';

describe('getElectionDestination', () => {
  it('sends the platform owner to the election verification panel', () => {
    assert.equal(getElectionDestination('superadmin'), '/admin/elections');
  });

  it('sends platform admins to the public hosting request form', () => {
    assert.equal(getElectionDestination('admin'), '/elections/request');
  });

  it('keeps election operators in their election workspace', () => {
    assert.equal(
      getElectionDestination('election_superadmin'),
      '/elections'
    );
    assert.equal(getElectionDestination('branch_admin'), '/elections');
  });
});
