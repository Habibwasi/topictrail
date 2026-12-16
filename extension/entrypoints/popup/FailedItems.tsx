import { ExtensionStorage } from '../../lib/extensionStorage';
import type { FailedItem } from '../../lib/types';

function site(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/**
 * Items the server refused as invalid, kept aside so they cannot block the queue (BAC-32 R-15).
 * Shown open, inside the status card (BAC-94 R-11).
 */
function FailedItems({ items }: { items: FailedItem[] }) {
  if (items.length === 0) return null;
  return (
    <details className="failed" open>
      <summary>
        {/* A span with the heading role: an <h2> inside <summary> can be hidden from heading
            navigation by the summary's button role (Chrome with NVDA). */}
        <span role="heading" aria-level={2} id="failed-heading" className="failed-heading">
          Could not upload ({items.length})
        </span>
      </summary>
      <section aria-labelledby="failed-heading">
        <p className="failed-why">
          TopicTrail refused these items as invalid. They stay only on this device until you delete them.
        </p>
        <ul>
          {items.map(({ item }) => (
            <li key={item.clientItemId}>
              <span className="failed-title">
                {item.title} ({site(item.sourceUrl)})
              </span>{' '}
              <button
                type="button"
                className="btn-text-danger"
                aria-label={`Delete "${item.title}"`}
                onClick={() => void ExtensionStorage.deleteFailed([item.clientItemId])}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => void ExtensionStorage.deleteFailed()}>
          Delete all
        </button>
      </section>
    </details>
  );
}

export default FailedItems;
