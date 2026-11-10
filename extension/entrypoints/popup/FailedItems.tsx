import { ExtensionStorage } from '../../lib/extensionStorage';
import type { FailedItem } from '../../lib/types';

function site(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** Items the server refused as invalid, kept aside so they cannot block the queue (BAC-32 R-15). */
function FailedItems({ items }: { items: FailedItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="failed-heading">
      <h2 id="failed-heading">Could not upload ({items.length})</h2>
      <p>TopicTrail refused these items as invalid. They stay only on this device until you delete them.</p>
      <ul>
        {items.map(({ item }) => (
          <li key={item.clientItemId}>
            {item.title} ({site(item.sourceUrl)}){' '}
            <button
              type="button"
              aria-label={`Delete "${item.title}"`}
              onClick={() => void ExtensionStorage.deleteFailed([item.clientItemId])}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => void ExtensionStorage.deleteFailed()}>
        Delete all
      </button>
    </section>
  );
}

export default FailedItems;
