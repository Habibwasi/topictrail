import { useState } from 'react';
import type { SignInResult } from '../../lib/auth';
import { sendToBackground } from '../../lib/messages';
import type { SignInNotice } from '../../lib/types';
import Header from './Header';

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
    <div className="screen">
      <Header />
      <main className="screen-body intro-body">
        <h1 className="screen-title screen-title-lg">Your trail of videos and pages, sorted by topic.</h1>
        <p className="intro-state" aria-live="polite">
          You are signed out.
        </p>
        {notice === 'SESSION_EXPIRED' && (
          <p className="notice" role="status">
            Your session has ended. Sign in again; items waiting on this device are kept.
          </p>
        )}
        {notice === 'SIGNUP_CLOSED' && (
          <p className="notice" role="status">
            This Google account isn't allowed to use TopicTrail yet.
          </p>
        )}
        {/* BAC-94 R-13 (Decision 2): the steps replace the old explanation sentence. */}
        <ol className="steps">
          <li>Sign in with Google</li>
          <li>Choose what may be captured</li>
          <li>Turn tracking on when you're ready</li>
        </ol>
        <p className="intro-note">TopicTrail captures nothing until all three are done.</p>
        <div className="screen-actions">
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void signIn()}>
            <span className="google-g" aria-hidden="true">
              G
            </span>
            Sign in with Google
          </button>
          {message && (
            <p className="form-error" role="alert">
              {message}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

export default SignInScreen;
