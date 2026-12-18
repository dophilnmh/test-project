import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getLoginErrorMessage } from './loginErrors.js';

describe('login error messages', () => {
  it('distinguishes the credential failure reasons', () => {
    assert.match(getLoginErrorMessage('CredentialsSignin', 'account_not_found'), /No account/);
    assert.match(getLoginErrorMessage('CredentialsSignin', 'invalid_password'), /password is incorrect/);
    assert.match(getLoginErrorMessage('CredentialsSignin', 'account_locked'), /locked/);
    assert.match(getLoginErrorMessage('CredentialsSignin', 'account_suspended'), /suspended/);
    assert.match(getLoginErrorMessage('CredentialsSignin', 'missing_credentials'), /Enter your/);
  });

  it('does not present unexpected server errors as credential failures', () => {
    assert.match(getLoginErrorMessage('Configuration', 'invalid_password'), /server error/);
    assert.match(getLoginErrorMessage('CredentialsSignin', 'unknown'), /Unable to sign in/);
  });
});
