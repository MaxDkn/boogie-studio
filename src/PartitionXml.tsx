import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Format, Morceau } from './jeu'
import { graver, reperes, nettoyerSVG } from './musicxml'
import { PartitionMidi } from './Partition'

type Props = { morceau:Morceau, position:number, deplacer:(p:number)=>void, apprendre:boolean, format:Format }
type Partition = ReturnType<typeof reperes> & Awaited<ReturnType<typeof graver>>

export default function PartitionXml({morceau,position,deplacer,apprendre,format}: Props) {
  const zone = useRef<HTMLDivElement>(null)
  const [partition,afficher] = useState<Partition>()
  const [erreur,signaler] = useState(false)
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
  if (erreur) return <>
    <small role="alert">Partition indisponible. Affichage simplifié du MIDI.</small>
    <PartitionMidi morceau={morceau} position={position} deplacer={deplacer} format={format}/>
  </>
  return <div ref={zone} className="gravure" aria-busy={!partition}
    aria-label={'Partition MusicXML, page '+page} onClick={e => {
      const note = (e.target as Element).closest('.note[id]')
      const visites = note && partition?.positions.get(note.id)
      if (visites?.length) deplacer(visites.reduce((a,b) => Math.abs(a-position)<=Math.abs(b-position)?a:b))
    }} />
}
