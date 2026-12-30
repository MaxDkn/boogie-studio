import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import type { Reperage } from './lecture'
import type { Format, Morceau } from './jeu'
import { graver, reperes, nettoyerSVG } from './musicxml'
import { PartitionMidi } from './Partition'

type Props = Reperage & { xml:string, morceau:Morceau, position:number, deplacer:(p:number)=>void, apprendre:boolean, format:Format }
type Partition = ReturnType<typeof reperes> & Awaited<ReturnType<typeof graver>>

export default function PartitionXml({xml,morceau,position,deplacer,apprendre,format,marqueurs,marquer}: Props) {
  const zone = useRef<HTMLDivElement>(null)
  const [survol, survoler] = useState<Element | null>(null)
  const bande = useRef<HTMLDivElement>(null)
  const [partition,afficher] = useState<Partition>()
  const [erreur,signaler] = useState(false)
  const [balises, placer] = useState<{x:number,y:number,p:number}[]>([])
  useEffect(() => {
    let fini = false
    let liberer = () => {}
    afficher(undefined)
    signaler(false)
    graver(xml,false,format).then(resultat => {
      liberer = () => resultat.outil.destroy()
      if (fini) return liberer()
      afficher({...resultat,...reperes(resultat.outil,morceau,!morceau.xml)})
    }).catch(() => { if (!fini) signaler(true) })
    return () => { fini = true; liberer() }
  },[morceau,xml,format])

  const page = partition?.pages[position] ?? 1
  const elements = useRef(new Map<string,Element>())
  useLayoutEffect(() => {
    if (!partition || !zone.current) return
    const svg = partition.outil.renderToSVG(page)
    const fragment = nettoyerSVG(svg)
    if (!fragment.querySelector("svg")) { signaler(true); return }
    survoler(null)
    elements.current.clear()
    fragment.querySelectorAll('.note[id]').forEach(n => elements.current.set(n.id,n))
    zone.current.replaceChildren(fragment)
  },[partition,page])
  useLayoutEffect(() => {
    if (!partition) return
    const actifs:Element[] = []
    for (const {id,gauche} of partition.points[position]) {
      if (apprendre && (morceau.origine==='catalogue'||morceau.origine==='json') && gauche !== (morceau.famille==='Basses')) continue
      const n = elements.current.get(id)
      if (n) {
        n.setAttribute('data-main',gauche?'g':'d')
        actifs.push(n)
      }
    }
    return () => actifs.forEach(n => n.removeAttribute('data-main'))
  },[partition,page,position,apprendre,morceau])
  useLayoutEffect(() => {
    const cadre = zone.current
    if (!cadre || !partition || !marqueurs.length) { placer([]); return }
    const ajuster = () => {
      const origine = cadre.parentElement!.getBoundingClientRect()
      placer(marqueurs.flatMap(p => {
        const note = partition.points[p].map(({id}) => elements.current.get(id)).find(Boolean)
        if (!note) return []
        const tete = (note.querySelector('.notehead') ?? note).getBoundingClientRect()
        const portee = (note.closest('.staff') ?? note).getBoundingClientRect()
        return [{x:tete.left + tete.width/2 - origine.left, y:Math.max(1,portee.top-origine.top-22), p}]
      }))
    }
    ajuster()
    const observer = new ResizeObserver(ajuster)
    observer.observe(cadre)
    return () => observer.disconnect()
  },[partition,page,marqueurs])

  useLayoutEffect(() => {
    const cadre = zone.current
    const trait = bande.current
    const mesure = survol?.closest('.measure')
    if (!cadre || !trait || !mesure || !survol || !cadre.contains(survol)) return
    const portees = Array.from(mesure.querySelectorAll('.staff'))
    const portee = survol.closest('.staff')
    if (!portee || !portees.length) return
    const main = (n:Element) => n.closest('.staff') === portees[0] ? 'd' : 'g'
    const notes = Array.from(mesure.querySelectorAll('.note'))
    const tete = (n:Element) => (n.querySelector('.notehead') ?? n).getBoundingClientRect()
    const ajuster = () => {
      const origine = cadre.parentElement!.getBoundingClientRect()
      const rect = tete(survol)
      const x = rect.left + rect.width/2
      // Les secondes d’un accord peuvent être décalées de la largeur d’une tête.
      const accord = survol.closest('.chord')
      const temps = partition?.positions.get(survol.id)?.[0]
      const ids = new Set(temps == null ? [] : partition?.points[temps].map(n => n.id))
      const colonne = notes.filter(n => {
        if (n === survol || ids.has(n.id) || accord?.contains(n)) return true
        const r = tete(n)
        return Math.abs(r.left + r.width/2 - x) < rect.width * .55
      })
      const limites = [...portees.map(p => p.getBoundingClientRect()), ...colonne.map(tete)]
      const haut = Math.min(...limites.map(r => r.top))
      const bas = Math.max(...limites.map(r => r.bottom))
      const largeur = Math.max(10,rect.width * 1.55)
      for (const n of notes) n.removeAttribute('data-survol')
      for (const n of colonne) n.setAttribute('data-survol',main(n))
      trait.dataset.survol = main(portee)
      Object.assign(trait.style, {
        left: (x - origine.left - largeur/2)+'px', top: (haut - origine.top - 3)+'px',
        width: largeur+'px', height: (bas - haut + 6)+'px'
      })
    }
    ajuster()
    const observer = new ResizeObserver(ajuster)
    observer.observe(cadre)
    return () => {
      observer.disconnect()
      delete trait.dataset.survol
      for (const n of notes) n.removeAttribute('data-survol')
    }
  }, [survol,partition,page])

  function viser(e:MouseEvent, clicDroit=false) {
    let note = (e.target as Element).closest('.note[id]')
    if (clicDroit && !note) {
      // Tolérance autour des têtes de notes, notamment sur une portée dense.
      let distance = 24
      for (const n of elements.current.values()) {
        const rect = (n.querySelector('.notehead') ?? n).getBoundingClientRect()
        const d = Math.hypot(rect.left+rect.width/2-e.clientX, rect.top+rect.height/2-e.clientY)
        if (d < distance) { distance = d; note = n }
      }
    }
    const visites = note && partition?.positions.get(note.id)
    if (!visites?.length) return
    const cible = visites.reduce((a,b) => Math.abs(a-position)<=Math.abs(b-position)?a:b)
    if (clicDroit) marquer(visites.find(p => marqueurs.includes(p)) ?? cible)
    else deplacer(cible)
  }

  if (erreur) return <>
    <small role="alert">Partition indisponible. Affichage simplifié du MIDI.</small>
    <PartitionMidi {...{morceau,position,deplacer,format,marqueurs,marquer}}/>
  </>
  return <>
    <div ref={zone} className="gravure" aria-busy={!partition}
      aria-label={'Partition MusicXML, page '+page}
      onPointerOver={e => {
        if (e.pointerType !== 'touch') survoler((e.target as Element).closest('.note'))
      }}
      onPointerLeave={() => survoler(null)}
      onClick={e => viser(e)}
      onContextMenu={e => { e.preventDefault(); viser(e,true) }} />
    <div ref={bande} className="survol-xml" aria-hidden="true" />
    {balises.map(({x,y,p}) => <button key={p} className="repere-xml"
      aria-label={`Marqueur, mesure ${morceau.jeu.etapes[p].mesure+1}`} style={{left:x,top:y}}
      onClick={() => deplacer(p)}
      onContextMenu={e => { e.preventDefault(); marquer(p) }} />)}
  </>
}
