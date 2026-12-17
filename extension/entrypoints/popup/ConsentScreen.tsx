import { useId, useState } from 'react';
import { ConsentManager } from '../../lib/consentManager';
import { CONSENT_TEXT } from '../../lib/consentVersion';
import { CONTENT_TYPES, type Account, type ContentType } from '../../lib/types';
import AccountMenu from './AccountMenu';
import Header from './Header';

const LABELS: Record<ContentType, string> = { VIDEO: 'Videos', ARTICLE: 'Articles and web pages' };
/** Shown under each choice; linked with aria-describedby, so the checkbox names stay as they are (BAC-94 R-14). */
const DESCRIPTIONS: Record<ContentType, string> = { VIDEO: 'YouTube videos you watch', ARTICLE: 'Pages you read for a while' };

function ConsentScreen({ account }: { account: Account }) {
  const [chosen, setChosen] = useState<ContentType[]>([]);
  const id = useId();

  const toggle = (type: ContentType) =>
    setChosen((cur) => (cur.includes(type) ? cur.filter((t) => t !== type) : [...cur, type]));

  return (
    <div className="screen">
      <Header>
        <AccountMenu account={account} />
      </Header>
      <main className="screen-body intro-body">
        <h1 className="screen-title">What may TopicTrail capture?</h1>
        <p className="intro-text">{CONSENT_TEXT}</p>
        <fieldset className="choices">
          <legend className="label-caps">Allow capturing</legend>
          {CONTENT_TYPES.map((type) => {
            const checked = chosen.includes(type);
            return (
              <div key={type} className={checked ? 'choice choice-checked' : 'choice'}>
                <input
                  id={`${id}-${type}`}
                  type="checkbox"
                  checked={checked}
                  aria-describedby={`${id}-${type}-desc`}
                  onChange={() => toggle(type)}
                />
                <span className="choice-text">
                  {/* The label's ::after covers the card, so a click anywhere on it toggles the box. */}
                  <label htmlFor={`${id}-${type}`} className="choice-label">
                    {LABELS[type]}
                  </label>
                  <span id={`${id}-${type}-desc`} className="choice-desc">
                    {DESCRIPTIONS[type]}
                  </span>
                </span>
              </div>
            );
          })}
        </fieldset>
        <div className="screen-actions">
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={chosen.length === 0}
            onClick={() => void ConsentManager.requestOptIn(chosen)}
          >
            Agree
          </button>
        </div>
      </main>
    </div>
  );
}

export default ConsentScreen;
