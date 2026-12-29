import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import type { Reperage } from './lecture'
import type { Format, Morceau } from './jeu'
import { graver, reperes, nettoyerSVG } from './musicxml'
import { PartitionMidi } from './Partition'

type Props = Reperage & { morceau:Morceau, position:number, deplacer:(p:number)=>void, apprendre:boolean, format:Format }
type Partition = ReturnType<typeof reperes> & Awaited<ReturnType<typeof graver>>

export default function PartitionXml({morceau,position,deplacer,apprendre,format,marqueurs,marquer}: Props) {
  const zone = useRef<HTMLDivElement>(null)
  const [partition,afficher] = useState<Partition>()
  const [erreur,signaler] = useState(false)
  const [balises, placer] = useState<{x:number,y:number,i:number}[]>([])
  useEffect(() => {
    let fini = false
    let liberer = () => {}
    afficher(undefined)
    graver(morceau.xml!,false,format).then(resultat => {
      liberer = () => resultat.outil.destroy()
      if (fini) return liberer()
      afficher({...resultat,...reperes(resultat.outil,morceau)})
    }).catch(() => { if (!fini) signaler(true) })
    return () => { fini = true; liberer() }
  },[morceau,format])

  const page = partition?.pages[position] ?? 1
  const elements = useRef(new Map<string,Element>())
  useLayoutEffect(() => {
    if (!partition || !zone.current) return
    const svg = partition.outil.renderToSVG(page)
    const fragment = nettoyerSVG(svg)
    if (!fragment.querySelector("svg")) { signaler(true); return }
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
      placer(marqueurs.flatMap((p,i) => {
        const note = partition.points[p].map(({id}) => elements.current.get(id)).find(Boolean)
        if (!note) return []
        const tete = (note.querySelector('.notehead') ?? note).getBoundingClientRect()
        const portee = (note.closest('.staff') ?? note).getBoundingClientRect()
        return [{x:tete.left + tete.width/2 - origine.left, y:Math.max(1,portee.top-origine.top-22), i}]
      }))
    }
    ajuster()
    const observer = new ResizeObserver(ajuster)
    observer.observe(cadre)
    return () => observer.disconnect()
  },[partition,page,marqueurs])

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
      onClick={e => viser(e)}
      onContextMenu={e => { e.preventDefault(); viser(e,true) }} />
    {balises.map(({x,y,i}) => <button key={i} className="repere-xml"
      aria-label={'Marqueur '+ 'AB'[i]} style={{left:x,top:y}}
      onClick={() => deplacer(marqueurs[i])}
      onContextMenu={e => { e.preventDefault(); marquer(marqueurs[i]) }}>{'AB'[i]}</button>)}
  </>
}
