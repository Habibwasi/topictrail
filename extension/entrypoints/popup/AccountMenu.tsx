import { useEffect, useId, useRef, useState, type FocusEvent } from 'react';
import { sendToBackground } from '../../lib/messages';
import type { Account } from '../../lib/types';

export function openPrivacySettings() {
  void browser.tabs.create({ url: browser.runtime.getURL('/privacy.html') });
}

export function signOut() {
  void sendToBackground({ type: 'sign-out' }).catch(() => undefined);
}

interface Props {
  account: Account;
  /** Shows the withdraw warning; left out on the consent screen, where there is no consent yet. */
  onWithdraw?: () => void;
}

/**
 * Who is signed in, and the account actions (BAC-94 R-7, replaces BAC-32's AccountBar). A
 * disclosure, not an ARIA menu, so its items stay plain buttons. Escape, a click outside and focus
 * moving out of it (Tab past the last item) close it, so the open panel never covers the focused control.
 */
function AccountMenu({ account, onWithdraw }: Props) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // relatedTarget is null when focus goes nowhere (e.g. a click on the panel's text); the
  // mousedown handler covers clicks outside, so only a move to another control closes the menu.
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null;
    if (next && !wrapper.current?.contains(next)) setOpen(false);
  };

  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className="account" ref={wrapper} onBlur={onBlur}>
      <button
        type="button"
        ref={button}
        className="account-button"
        aria-label="Account menu"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <span aria-hidden="true">{account.email.charAt(0).toUpperCase() || '?'}</span>
      </button>
      <div id={panelId} className="account-panel" hidden={!open}>
        {open && (
          <>
            <p className="account-who">
              <span className="muted">Signed in as</span>
              <strong>{account.email}</strong>
            </p>
            <hr />
            <button type="button" className="account-item" onClick={choose(openPrivacySettings)}>
              Privacy settings
            </button>
            <button type="button" className="account-item" onClick={choose(signOut)}>
              Sign out
            </button>
            {onWithdraw && (
              <>
                <hr />
                <button type="button" className="account-item account-item-danger" onClick={choose(onWithdraw)}>
                  Withdraw consent
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default AccountMenu;
