import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useRaccourcis } from './raccourcis'

const piano = Array.from({ length: 88 }, (_, i) => i + 21)
  .filter(n => [0,2,4,5,7,9,11].includes(n % 12))
const central = piano.filter(n => n >= 36 && n <= 84)
const noms = ['Do', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si']
// Une octave fixe sur AZERTY, du do central au do suivant.
const doCentral = 60
const lettres = 'QZSEDFTGYHUJK'

type Props = { complet: boolean, gauche: number[], droite: number[], jouer: (n: number, enfoncee:boolean) => void }

export default function Clavier({ complet, gauche, droite, jouer }: Props) {
  const blanches = complet ? piano : central
  const appuis = useRef(new Map<string, number>())
  const positions = useRef(new Map<string, {x:number, y:number}>())
  const [actives, afficher] = useState<number[]>([])
  function appuyer(id:string, n:number) {
    const avant = appuis.current.get(id)
    if (avant === n) return
    if (avant !== undefined) jouer(avant, false)
    appuis.current.set(id, n)
    afficher([...appuis.current.values()])
    jouer(n, true)
  }
  function relacher(id:string) {
    positions.current.delete(id)
    const n = appuis.current.get(id)
    if (n === undefined) return
    appuis.current.delete(id)
    afficher([...appuis.current.values()])
    jouer(n, false)
  }
  useRaccourcis(true, e => {
    const index = e.key.length === 1 ? lettres.indexOf(e.key.toUpperCase()) : -1
    if (index < 0) return
    e.preventDefault()
    if (!e.repeat) appuyer(e.code || e.key.toUpperCase(), doCentral + index)
  })
  const lever = useEffectEvent((e:KeyboardEvent) => relacher(e.code || e.key.toUpperCase()))
  const vider = useEffectEvent(() => {
    for (const id of appuis.current.keys()) relacher(id)
    positions.current.clear()
  })
  useEffect(() => {
    window.addEventListener('keyup', lever)
    window.addEventListener('blur', vider)
    return () => {
      window.removeEventListener('keyup', lever)
      window.removeEventListener('blur', vider)
    }
  }, [])

  function touche(n: number, repos: string) {
    return {
      role: 'button',
      tabIndex: 0,
      'data-note': n,
      'aria-label': noms[n % 12] + ' ' + (Math.floor(n / 12) - 1),
      'aria-keyshortcuts': lettres[n - doCentral],
      className: actives.includes(n) ? 'appui' : undefined,
      fill: gauche.includes(n) ? 'var(--bleu)' : droite.includes(n) || actives.includes(n) ? 'var(--orange)' : repos,
      // Le clic synthétique des outils d’accessibilité ne passe pas par pointerdown.
      onClick: (e: React.MouseEvent) => { if (!e.detail) { jouer(n, true); jouer(n, false) } },
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          if (!e.repeat) appuyer(e.code || e.key.toUpperCase(), n)
        }
      },
    }
  }

  function glisser(e: React.PointerEvent<SVGSVGElement>) {
    const svg = e.currentTarget
    const id = String(e.pointerId)
    const avant = positions.current.get(id)
    if (!avant) return
    if (!(e.buttons & 1)) return relacher(id)
    const dx = e.clientX - avant.x, dy = e.clientY - avant.y
    // Un mouvement rapide peut traverser plusieurs touches entre deux événements.
    const largeur = svg.getBoundingClientRect().width / blanches.length
    const pas = Math.min(120, Math.max(1, Math.ceil(Math.hypot(dx, dy) / (largeur / 3))))
    for (let i = 1; i <= pas; i++) {
      const cible = document.elementFromPoint(avant.x + dx*i/pas, avant.y + dy*i/pas)
      if (cible instanceof SVGRectElement && svg.contains(cible)) appuyer(id, Number(cible.dataset.note))
    }
    positions.current.set(id, {x:e.clientX, y:e.clientY})
  }

  return <svg className="clavier" viewBox={`0 0 ${blanches.length * 30} 134`} role="group" aria-label="Piano"
    onPointerDown={e => {
      if (e.button !== 0 || !(e.target instanceof SVGRectElement)) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      positions.current.set(String(e.pointerId), {x:e.clientX, y:e.clientY})
      appuyer(String(e.pointerId), Number(e.target.dataset.note))
    }}
    onPointerMove={glisser}
    onPointerUp={e => relacher(String(e.pointerId))}
    onPointerCancel={e => relacher(String(e.pointerId))}
    onLostPointerCapture={e => relacher(String(e.pointerId))}>
    {blanches.map((note, i) => <g key={note}>
      <rect x={30 * i + .6} width="28.8" height="133" rx="3" {...touche(note, '#fff')} />
      {note % 12 === 0 && <text x={30 * i + 15} y="120" textAnchor="middle" pointerEvents="none"
        fontSize="10" fill={gauche.includes(note) || droite.includes(note) || actives.includes(note) ? '#fff' : '#797974'}>Do{note / 12 - 1}</text>}
    </g>)}
    {blanches.map((note, i) => blanches[i + 1] === note + 2 && (
      <rect key={note + 1} x={30 * i + 21} y="-5" width="18" height="87" rx="3"
        {...touche(note + 1, '#222322')} stroke="#222322" strokeWidth="1.5" />
    ))}
  </svg>
}
