export function getLoginErrorMessage(error, code) {
  if (error !== 'CredentialsSignin') {
    return 'Unable to sign in due to a server error. Please try again or contact support.';
  }

  switch (code) {
    case 'missing_credentials':
      return 'Enter your email or username and password.';
    case 'account_not_found':
      return 'No account was found with that email or username.';
    case 'invalid_password':
      return 'The password is incorrect.';
    case 'account_locked':
      return 'This account is temporarily locked. Try again after 15 minutes.';
    case 'account_suspended':
      return 'This account is suspended. Contact support.';
    default:
      return 'Unable to sign in with those credentials. Contact support if the problem continues.';
  }
}
