import { useEffect, useRef } from 'react';
import { AlertTriangleIcon } from '../lib/ui/icons';

interface Props {
  /** Items not uploaded yet, queued or failed; they are deleted with the withdrawal (BAC-26 R-26). */
  count: number;
  /** The popup shows this as its page title, the privacy page as a section heading. */
  headingLevel: 'h1' | 'h2';
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * The warning before consent is withdrawn (BAC-26 R-26, BAC-48 R-6). Cancel has focus; Escape cancels.
 * Styled by each page (BAC-94 R-15): stacked in the popup, side by side on the privacy page.
 */
export default function WithdrawWarning({ count, headingLevel: Heading, onCancel, onConfirm }: Props) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);

  return (
    <div
      className="warning"
      role="alertdialog"
      aria-labelledby="withdraw-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
    >
      <span className="warning-tile" aria-hidden="true">
        <AlertTriangleIcon />
      </span>
      <Heading id="withdraw-title" className="screen-title">
        Withdraw consent?
      </Heading>
      <p className="warning-text">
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
      <div className="warning-actions">
        <button type="button" className="btn btn-primary" ref={cancel} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-secondary btn-danger-text" onClick={onConfirm}>
          Withdraw and delete
        </button>
      </div>
    </div>
  );
}
