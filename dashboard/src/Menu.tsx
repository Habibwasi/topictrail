import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export type MenuEntry =
  | { kind: 'button'; label: string; ariaLabel?: string; danger?: boolean; disabled?: boolean; onSelect: () => void }
  | { kind: 'link'; label: string; href: string }
  | { kind: 'separator' }

interface MenuProps {
  /** The trigger's accessible name, e.g. "Account" or "More actions for <title>". */
  label: string
  /** What the trigger shows (an icon or a letter); hidden from assistive technology. */
  trigger: ReactNode
  triggerClassName?: string
  /** Text shown above the items, outside the menu role (e.g. the signed-in email). */
  header?: ReactNode
  entries: MenuEntry[]
}

/**
 * BAC-93 R-4, R-10: the menu-button pattern. Opening moves focus to the first item; Arrow Up/Down
 * wrap, Home/End jump; Escape closes and returns focus to the trigger; Tab or a click outside
 * closes. Choosing an item closes the menu and returns focus to the trigger before it runs, so a
 * dialog it opens returns focus there too.
 */
export function Menu({ label, trigger, triggerClassName, header, entries }: MenuProps) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const triggerId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<'first' | 'last' | null>(null)

  useEffect(() => {
    if (!open) return
    const items = menuItems(menuRef.current)
    if (pendingFocus.current === 'last') items.at(-1)?.focus()
    else items[0]?.focus()
    pendingFocus.current = null

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  function close(returnFocus: boolean) {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      pendingFocus.current = event.key === 'ArrowUp' ? 'last' : 'first'
      setOpen(true)
    }
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = menuItems(menuRef.current)
    const index = items.indexOf(document.activeElement as HTMLElement)
    let next: number | null = null
    if (event.key === 'ArrowDown') next = (index + 1) % items.length
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else if (event.key === 'Escape') {
      event.preventDefault()
      close(true)
      return
    } else if (event.key === 'Tab') {
      // Let focus move on with Tab; only the menu closes.
      setOpen(false)
      return
    }
    if (next !== null) {
      event.preventDefault()
      items[next]?.focus()
    }
  }

  return (
    <div className="menu-root" ref={rootRef}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={onTriggerKeyDown}
      >
        {trigger}
      </button>
      {open && (
        <div className="menu-popover">
          {header && <div className="menu-header">{header}</div>}
          <div ref={menuRef} id={menuId} role="menu" aria-labelledby={triggerId} onKeyDown={onMenuKeyDown}>
            {entries.map((entry, position) => {
              if (entry.kind === 'separator') return <div key={`sep-${position}`} role="separator" className="menu-separator" />
              if (entry.kind === 'link') {
                return (
                  <a key={entry.label} role="menuitem" tabIndex={-1} className="menu-item" href={entry.href} target="_blank" rel="noopener noreferrer" onClick={() => close(true)}>
                    {entry.label}
                  </a>
                )
              }
              return (
                <button
                  key={entry.label}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className={entry.danger ? 'menu-item danger' : 'menu-item'}
                  aria-label={entry.ariaLabel}
                  aria-disabled={entry.disabled || undefined}
                  onClick={() => {
                    // aria-disabled, not disabled: the item stays focusable and announced (APG menu pattern).
                    if (entry.disabled) return
                    close(true)
                    entry.onSelect()
                  }}
                >
                  {entry.label}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function menuItems(menu: HTMLElement | null): HTMLElement[] {
  return menu ? Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]')) : []
}
