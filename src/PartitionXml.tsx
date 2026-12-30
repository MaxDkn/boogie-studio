import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Reperage } from './lecture'
import type { Format, Morceau } from './jeu'
import { graver, reperes, nettoyerSVG } from './musicxml'
import { PartitionMidi } from './Partition'

type Colonne = {
  note: Element, notes: Element[], haut: number, bas: number, x: number, rayon: number
}

type Props = Reperage & { xml:string, morceau:Morceau, position:number, deplacer:(p:number)=>void, apprendre:boolean, format:Format }
type Partition = ReturnType<typeof reperes> & Awaited<ReturnType<typeof graver>>

export default function PartitionXml({xml,morceau,position,deplacer,apprendre,format,marqueurs,marquer}: Props) {
  const zone = useRef<HTMLDivElement>(null)
  const [colonnes, definirColonnes] = useState<Colonne[]>([])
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
    if (!cadre || !partition) { definirColonnes([]); return }
    // Mesurer une fois par mise en page, jamais à chaque déplacement de souris.
    const ajuster = () => {
      const origine = cadre.parentElement!.getBoundingClientRect()
      const cibles: Colonne[] = []
      for (const mesure of cadre.querySelectorAll('.measure')) {
        const portees = Array.from(mesure.querySelectorAll('.staff'), p => p.getBoundingClientRect())
        if (!portees.length) continue
        const haut = Math.min(...portees.map(r => r.top)) - origine.top - 3
        const bas = Math.max(...portees.map(r => r.bottom)) - origine.top + 3
        const tetes = Array.from(mesure.querySelectorAll('.note[id]'), note => {
          const r = (note.querySelector('.notehead') ?? note).getBoundingClientRect()
          return { note, x:r.left + r.width/2 - origine.left, rayon:Math.max(3,r.width*.55),
            accord:note.closest('.chord'), temps:partition.positions.get(note.id)?.[0] }
        }).sort((a,b) => a.x-b.x)
        for (const t of tetes) {
          if (t.temps == null) continue
          const derniere = cibles.at(-1)
          if (derniere && Math.abs(derniere.x-t.x)<1 && derniere.haut===haut) continue
          const notes = tetes.filter(n => n.temps === t.temps || (t.accord && n.accord === t.accord)
            || Math.abs(n.x-t.x) < t.rayon).map(n => n.note)
          cibles.push({note:t.note, notes, haut, bas, x:t.x, rayon:t.rayon})
        }
      }
      definirColonnes(cibles)
    }
    ajuster()
    const observer = new ResizeObserver(ajuster)
    observer.observe(cadre)
    return () => observer.disconnect()
  }, [partition,page])

  function survoler(colonne:Colonne, actif:boolean) {
    const haut = colonne.note.closest('.measure')?.querySelector('.staff')
    for (const note of colonne.notes) {
      if (actif) note.setAttribute('data-survol', haut?.contains(note) ? 'd' : 'g')
      else note.removeAttribute('data-survol')
    }
  }

  function viser(note:Element, clicDroit=false) {
    const visites = partition?.positions.get(note.id)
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
    />
    {colonnes.map(c => <div key={c.note.id} className="cible-xml" aria-hidden="true"
      style={{left:c.x-c.rayon, top:c.haut, width:2*c.rayon, height:c.bas-c.haut}}
      onPointerEnter={e => { if (e.pointerType !== 'touch') survoler(c,true) }}
      onPointerLeave={() => survoler(c,false)}
      onClick={() => viser(c.note)}
      onContextMenu={e => { e.preventDefault(); viser(c.note,true) }} />)}
    {balises.map(({x,y,p}) => <button key={p} className="repere-xml"
      aria-label={`Marqueur, mesure ${morceau.jeu.etapes[p].mesure+1}`} style={{left:x,top:y}}
      onClick={() => deplacer(p)}
      onContextMenu={e => { e.preventDefault(); marquer(p) }} />)}
  </>
}
