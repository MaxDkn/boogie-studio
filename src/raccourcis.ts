import { useEffect, useEffectEvent } from 'react'

// Laisser les formulaires, menus et raccourcis système gérer leurs propres touches.
export function useRaccourcis(actif: boolean, traiter: (e: KeyboardEvent) => void) {
  const appuyer = useEffectEvent((e: KeyboardEvent) => {
    if (!actif || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.target instanceof Element && e.target.closest(
      'dialog, [role="menu"], input:not([type="range"]), textarea, select, [contenteditable]'
    )) return
    traiter(e)
  })
  useEffect(() => {
    if (!actif) return
    window.addEventListener('keydown', appuyer)
    return () => window.removeEventListener('keydown', appuyer)
  }, [actif])
}
