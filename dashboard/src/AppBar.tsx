import { LogoMark } from './icons'
import { Menu } from './Menu'

export type View = 'library' | 'privacy' | 'topics'

const NAV: { view: View; label: string }[] = [
  { view: 'library', label: 'Library' },
  { view: 'topics', label: 'Topics' },
  { view: 'privacy', label: 'Privacy' },
]

interface AppBarProps {
  view: View
  /** Called only for a view other than the current one. */
  onNavigate: (view: View) => void
  email: string | null
  onSignOut: () => void
}

/** BAC-93 R-3, R-4: logo, the three views as buttons, and the account menu. */
export function AppBar({ view, onNavigate, email, onSignOut }: AppBarProps) {
  const initial = email?.trim().charAt(0).toUpperCase() || '?'
  return (
    <header className="app-bar">
      <div className="app-bar-inner">
        <span className="logo"><LogoMark />TopicTrail</span>
        <nav className="app-nav" aria-label="Main">
          {NAV.map((entry) => (
            <button
              key={entry.view}
              type="button"
              className="nav-button"
              aria-current={view === entry.view ? 'page' : undefined}
              onClick={() => { if (view !== entry.view) onNavigate(entry.view) }}
            >
              {entry.label}
            </button>
          ))}
        </nav>
        <Menu
          label="Account"
          triggerClassName="avatar"
          trigger={<span aria-hidden="true">{initial}</span>}
          header={<p className="menu-email">{email ? <>Signed in as <strong>{email}</strong></> : 'Signed in'}</p>}
          entries={[{ kind: 'button', label: 'Sign out', onSelect: onSignOut }]}
        />
      </div>
    </header>
  )
}
