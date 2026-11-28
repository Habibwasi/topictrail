import { useEffect, useRef } from 'react';

interface Props {
  /** Items not uploaded yet, queued or failed; they are deleted with the withdrawal (BAC-26 R-26). */
  count: number;
  /** The popup shows this as its page title, the privacy page as a section heading. */
  headingLevel: 'h1' | 'h2';
  onCancel: () => void;
  onConfirm: () => void;
}

/** The warning before consent is withdrawn (BAC-26 R-26, BAC-48 R-6). Cancel has focus; Escape cancels. */
export default function WithdrawWarning({ count, headingLevel: Heading, onCancel, onConfirm }: Props) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);

  return (
    <div
      role="alertdialog"
      aria-labelledby="withdraw-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
    >
      <Heading id="withdraw-title">Withdraw consent?</Heading>
      <p>
        Tracking will stop and your consent will be withdrawn.{' '}
        {count === 0 ? (
          'No items are waiting to be uploaded.'
        ) : (
          <>
            The <strong>{count}</strong> {count === 1 ? 'item' : 'items'} not yet uploaded will be{' '}
            <strong>permanently deleted</strong> from this browser.
          </>
        )}
      </p>
      <button type="button" ref={cancel} onClick={onCancel}>
        Cancel
      </button>{' '}
      <button type="button" onClick={onConfirm}>
        Withdraw and delete
      </button>
    </div>
  );
}
