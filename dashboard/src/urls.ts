// Every link built from API data goes through this (BAC-61 R-14). Moved here from ItemRow.tsx in
// BAC-93, when the item row was replaced by cards, list rows and tiles.

/** True only for http and https URLs. */
export function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}
