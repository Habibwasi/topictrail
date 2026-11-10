import { useState } from 'react';
import type { SwitchChoice } from '../../lib/auth';
import { sendToBackground } from '../../lib/messages';
import type { PendingSwitch } from '../../lib/types';
import { signInMessage } from './SignInScreen';

interface Props {
  pending: PendingSwitch;
}

/** Signing in as another account while the last one has items waiting (BAC-32 R-7). */
function AccountSwitchWarning({ pending }: Props) {
  const { account, previous, waiting } = pending;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const items = waiting === 1 ? 'item' : 'items';

  const choose = async (choice: SwitchChoice) => {
    setBusy(true);
    try {
      setMessage(signInMessage(await sendToBackground({ type: 'confirm-switch', choice })));
    } catch {
      setMessage('That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <h1>Switch account?</h1>
      <p>
        You are signing in as <strong>{account.email}</strong>. The last account on this device,{' '}
        <strong>{previous.email}</strong>, has <strong>{waiting}</strong> {items} that {waiting === 1 ? 'is' : 'are'} not
        uploaded yet.
      </p>
      <p>
        If you keep them, they stay on this device and upload only when {previous.email} signs in again. They are never
        uploaded to {account.email}. If you delete them, they are removed from this device for good.
      </p>
      {/* Keeping is the safe default (R-7), so it has the focus. */}
      <button type="button" autoFocus disabled={busy} onClick={() => void choose('keep')}>
        Keep them
      </button>{' '}
      <button type="button" disabled={busy} onClick={() => void choose('delete')}>
        Delete them
      </button>{' '}
      <button type="button" disabled={busy} onClick={() => void choose('cancel')}>
        Cancel
      </button>
      {message && <p role="alert">{message}</p>}
    </main>
  );
}

export default AccountSwitchWarning;
