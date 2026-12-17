import type { ReactNode } from 'react';
import { MarkIcon } from '../../lib/ui/icons';

interface Props {
  /** The main screen has no other title, so its wordmark is the page's `h1` (BAC-94 R-4). */
  wordmarkIsHeading?: boolean;
  /** The account menu, on signed-in screens only (R-6). */
  children?: ReactNode;
}

/** The popup header: the mark, the wordmark and the account button (BAC-94 R-6). */
function Header({ wordmarkIsHeading = false, children }: Props) {
  const Wordmark = wordmarkIsHeading ? 'h1' : 'span';
  return (
    <header className="popup-header">
      <MarkIcon />
      <Wordmark className="wordmark">TopicTrail</Wordmark>
      {children}
    </header>
  );
}

export default Header;
