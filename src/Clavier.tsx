import { useEffect, useRef, useState } from 'react'
import { useRaccourcis } from './raccourcis'

const piano = Array.from({ length: 88 }, (_, i) => i + 21)
  .filter(n => [0,2,4,5,7,9,11].includes(n % 12))
const central = piano.filter(n => n >= 36 && n <= 84)
const noms = ['Do', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si']
// Deux rangées AZERTY, dans l’ordre des demi-tons à partir du do.
const lettres = 'QZSEDFTGYHUJKOLPM'

type Props = { complet: boolean, gauche: number[], droite: number[], jouer: (n: number, clavier?: boolean) => void }

export default function Clavier({ complet, gauche, droite, jouer }: Props) {
  const blanches = complet ? piano : central
  const [base, changerBase] = useState(60)
  const appuis = useRef(new Map<string, number>())
  const positions = useRef(new Map<string, {x:number, y:number}>())
  const [actives, afficher] = useState<number[]>([])
  function appuyer(id:string, n:number, clavier=false) {
    if (appuis.current.get(id) === n) return
    appuis.current.set(id, n)
    afficher([...appuis.current.values()])
    jouer(n, clavier)
  }
  function relacher(id:string) {
    positions.current.delete(id)
    if (appuis.current.delete(id)) afficher([...appuis.current.values()])
  }
  useRaccourcis(true, e => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (e.target instanceof HTMLInputElement) return
      e.preventDefault()
      if (!e.repeat) changerBase(b => Math.max(complet ? 12 : 36,
        Math.min(complet ? 96 : 72, b + (e.key === 'ArrowUp' ? 12 : -12))))
      return
    }
    const index = e.key.length === 1 ? lettres.indexOf(e.key.toUpperCase()) : -1
    if (index < 0 || base + index < blanches[0] || base + index > blanches[blanches.length-1]) return
    e.preventDefault()
    if (!e.repeat) appuyer(e.code || e.key.toUpperCase(), base + index, true)
  })
  useEffect(() => {
    const lever = (e:KeyboardEvent) => relacher(e.code || e.key.toUpperCase())
    const vider = () => { appuis.current.clear(); positions.current.clear(); afficher([]) }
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
      'aria-keyshortcuts': lettres[n - base],
      className: actives.includes(n) ? 'appui' : undefined,
      fill: gauche.includes(n) ? 'var(--bleu)' : droite.includes(n) || actives.includes(n) ? 'var(--orange)' : repos,
      // Le clic synthétique des outils d’accessibilité ne passe pas par pointerdown.
      onClick: (e: React.MouseEvent) => { if (!e.detail) jouer(n) },
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          if (!e.repeat) jouer(n)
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

  function lettre(n:number, x:number, noire:boolean) {
    if (!lettres[n-base]) return null
    const claire = noire || gauche.includes(n) || droite.includes(n) || actives.includes(n)
    return <text aria-hidden="true" className="lettre" x={x} y={noire ? 72 : 103} textAnchor="middle"
      pointerEvents="none" fontSize="12" fill={claire ? '#fff' : '#656b76'}>{lettres[n-base]}</text>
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
    <title>Q S D F G H J K L M · Z E T Y U O P · ↑ ↓ Octave</title>
    {blanches.map((note, i) => <g key={note}>
      <rect x={30 * i + .6} width="28.8" height="133" rx="3" {...touche(note, '#fff')} />
      {lettre(note, 30 * i + 15, false)}
      {note % 12 === 0 && <text x={30 * i + 15} y="120" textAnchor="middle" pointerEvents="none"
        fontSize="10" fill={gauche.includes(note) || droite.includes(note) || actives.includes(note) ? '#fff' : '#797974'}>Do{note / 12 - 1}</text>}
    </g>)}
    {blanches.map((note, i) => blanches[i + 1] === note + 2 && (
      <g key={note + 1}>
        <rect x={30 * i + 21} y="-5" width="18" height="87" rx="3"
          {...touche(note + 1, '#222322')} stroke="#222322" strokeWidth="1.5" />
        {lettre(note+1, 30 * i + 30, true)}
      </g>
    ))}
  </svg>
}
