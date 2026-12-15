import { useState } from 'react';
import { ConsentManager } from '../../lib/consentManager';
import { CONSENT_TEXT } from '../../lib/consentVersion';
import { CONTENT_TYPES, type Account, type ContentType } from '../../lib/types';
import AccountMenu from './AccountMenu';
import Header from './Header';

const LABELS: Record<ContentType, string> = { VIDEO: 'Videos', ARTICLE: 'Articles and web pages' };

function ConsentScreen({ account }: { account: Account }) {
  const [chosen, setChosen] = useState<ContentType[]>([]);

  const toggle = (type: ContentType) =>
    setChosen((cur) => (cur.includes(type) ? cur.filter((t) => t !== type) : [...cur, type]));

  return (
    <div className="screen">
      {/* PR 2 of BAC-94 restyles this screen; until then the wordmark stays its h1. */}
      <Header wordmarkIsHeading>
        <AccountMenu account={account} />
      </Header>
      <main className="screen-body">
        <p>{CONSENT_TEXT}</p>
        <fieldset>
          <legend>Allow capturing</legend>
          {CONTENT_TYPES.map((type) => (
            <label key={type}>
              <input type="checkbox" checked={chosen.includes(type)} onChange={() => toggle(type)} />
              {LABELS[type]}
            </label>
          ))}
        </fieldset>
        <button type="button" disabled={chosen.length === 0} onClick={() => void ConsentManager.requestOptIn(chosen)}>
          Agree
        </button>
      </main>
    </div>
  );
}

export default ConsentScreen;
