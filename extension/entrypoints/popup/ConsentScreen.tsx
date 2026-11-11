import { useState } from 'react';
import { ConsentManager } from '../../lib/consentManager';
import { CONSENT_TEXT } from '../../lib/consentVersion';
import { CONTENT_TYPES, type Account, type ContentType } from '../../lib/types';
import AccountBar from './AccountBar';

const LABELS: Record<ContentType, string> = { VIDEO: 'Videos', ARTICLE: 'Articles and web pages' };

function ConsentScreen({ account }: { account: Account }) {
  const [chosen, setChosen] = useState<ContentType[]>([]);

  const toggle = (type: ContentType) =>
    setChosen((cur) => (cur.includes(type) ? cur.filter((t) => t !== type) : [...cur, type]));

  return (
    <main>
      <h1>TopicTrail</h1>
      <AccountBar account={account} />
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
  );
}

export default ConsentScreen;
