import { sendToBackground } from '../../lib/messages';
import type { Account } from '../../lib/types';

/** Who is signed in, and the way out (BAC-32 R-1, R-5). */
function AccountBar({ account }: { account: Account }) {
  return (
    <p>
      Signed in as <strong>{account.email}</strong>{' '}
      <button type="button" onClick={() => void sendToBackground({ type: 'sign-out' }).catch(() => undefined)}>
        Sign out
      </button>
    </p>
  );
}

export default AccountBar;
