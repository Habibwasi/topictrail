import { useState } from 'react';
import type { SignInResult } from '../../lib/auth';
import { sendToBackground } from '../../lib/messages';
import type { SignInNotice } from '../../lib/types';

interface Props {
  notice: SignInNotice | null;
}

/** What to tell the user after a sign-in attempt. Never contains error details. */
export function signInMessage(result: SignInResult): string | null {
  if (result.status !== 'error') return null;
  return result.reason === 'NOT_CONFIGURED'
    ? 'Sign-in is not set up in this version of TopicTrail.'
    : 'Sign-in did not work. Please try again.';
}

/** The first screen: nothing happens before the user signs in (BAC-32 R-1). */
function SignInScreen({ notice }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const signIn = async () => {
    setBusy(true);
    setMessage(null);
    try {
      // On success the stored account changes and App shows the next screen.
      setMessage(signInMessage(await sendToBackground({ type: 'sign-in' })));
    } catch {
      setMessage('Sign-in did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <h1>TopicTrail</h1>
      <p aria-live="polite">You are signed out.</p>
      {notice === 'SESSION_EXPIRED' && (
        <p role="status">Your session has ended. Sign in again; items waiting on this device are kept.</p>
      )}
      {notice === 'SIGNUP_CLOSED' && <p role="status">This Google account isn't allowed to use TopicTrail yet.</p>}
      <p>
        Sign in to start. TopicTrail captures nothing until you are signed in, have chosen what may be captured, and
        have turned tracking on.
      </p>
      <button type="button" disabled={busy} onClick={() => void signIn()}>
        Sign in with Google
      </button>
      {message && <p role="alert">{message}</p>}
    </main>
  );
}

export default SignInScreen;
