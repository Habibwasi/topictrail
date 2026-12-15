// BAC-93 R-12: the grid/list choice is the only value the dashboard stores (BAC-60 R-8, BAC-61 R-15).
// It is a device preference, not account data, so it is kept across sign-outs.

export type LibraryView = 'grid' | 'list'

export const LIBRARY_VIEW_KEY = 'tt.libraryView'

/** Grid unless the stored value is exactly "list"; storage that throws (blocked, private mode) means grid. */
export function loadLibraryView(): LibraryView {
  try {
    return localStorage.getItem(LIBRARY_VIEW_KEY) === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

/** Best effort: if storage refuses, the choice simply lasts until the page closes. */
export function saveLibraryView(view: LibraryView): void {
  try {
    localStorage.setItem(LIBRARY_VIEW_KEY, view)
  } catch {
    // Ignored on purpose (R-12).
  }
}
