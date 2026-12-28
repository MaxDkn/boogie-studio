import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { formatEcran, formatStandard, type Morceau, type Note } from './jeu'
import { connecter, ecouter, sonner } from './piano'
import Bibliotheque from './Bibliotheque'
import { PartitionMidi } from './Partition'
import PartitionXml from './PartitionXml'
import { prechargerVerovio } from './musicxml'
import Clavier from './Clavier'

import { Button } from '@pikoloo/darwin-ui/button'
import { ChevronLeft, Piano, Play, Square } from 'lucide-react'

type Etat = {
  mode: 'repos' | 'ecoute' | 'apprentissage' | 'termine'
  position: number
  jouees: number[]
  touches?: Note[]
}
const debut: Etat = { mode: 'repos', position: 0, jouees: [] }

type Props = {etudes:Morceau[], imports:Morceau[], dansProjet:boolean, alerte:string}
export default function App({ etudes, imports: initiaux, dansProjet, alerte }: Props) {
  const [imports, enregistrer] = useState(initiaux)
  const [selection, choisir] = useState<Morceau | null>(null)
  useEffect(() => { void prechargerVerovio() }, [])

  return <>
    <Bibliotheque dansProjet={dansProjet} alerte={alerte} etudes={etudes} imports={imports} enregistrer={enregistrer}
      ouverte={!selection} travailler={choisir} />
    {selection && <Atelier morceau={selection} revenir={() => choisir(null)} />}
  </>
}

function Partition({morceau, position, deplacer, apprendre}: {
  morceau:Morceau, position:number, deplacer:(p:number)=>void, apprendre:boolean
}) {
  const cadre = useRef<HTMLDivElement>(null)
  const [format, ajuster] = useState(formatStandard)
  useLayoutEffect(() => {
    const element = cadre.current!
    function mesurer() {
      if (!element.clientWidth || !element.clientHeight) return
      const suivant = formatEcran(element.clientWidth, element.clientHeight)
      ajuster(f => f.colonnes === suivant.colonnes && f.lignes === suivant.lignes ? f : suivant)
    }
    mesurer()
    const observer = new ResizeObserver(mesurer)
    observer.observe(element)
    return () => observer.disconnect()
  },[])
  const props = {morceau,position,deplacer,format}
  return <div ref={cadre} className="feuille">
    {morceau.xml
      ? <PartitionXml {...props} apprendre={apprendre} />
      : <PartitionMidi {...props} />}
  </div>
}

function Atelier({ morceau, revenir }: { morceau: Morceau, revenir: () => void }) {
  const { mesures, famille } = morceau
  const basse = famille === 'Basses'

  const midi = morceau.origine !== 'catalogue' && morceau.origine !== 'json'
  const { etapes } = morceau.jeu
  const attendues = useCallback((p: number) => etapes[p].notes
    .filter(n => midi || n.gauche === basse), [midi, basse, etapes])
  const prochaine = useCallback((p: number) => {
    while (p < etapes.length && !attendues(p).length) p++
    return p
  }, [etapes, attendues])
  const [erreur, alerter] = useState('')
  const [etat, modifier] = useState(debut)
  const [sansMidi, signaler] = useState(false)
  const { mode, position, jouees } = etat
  const lecture = mode === 'ecoute'
  const apprendre = mode === 'apprentissage'
  const mesure = etapes[position].mesure
  const touches = apprendre ? attendues(position).filter(n => !jouees.includes(n.hauteur))
    : lecture ? etat.touches ?? [] : etapes[position].notes.concat(
      !midi && position % 2 && !attendues(position).length ? etapes[position-1].notes.filter(n => !n.gauche) : [])

  const valider = useCallback((n: number) => {
    modifier(etape => {
      if (etape.mode !== 'apprentissage') return etape
      const p = etape.position
      const cibles = new Set(attendues(p).map(note => note.hauteur))
      if (!cibles.has(n) || etape.jouees.includes(n)) return etape
      const jouees = [...etape.jouees, n]
      if (jouees.length < cibles.size) return { ...etape, jouees }
      const suite = prochaine(p + 1)
      if (suite >= etapes.length) return { ...debut, mode: 'termine' }
      return { ...etape, position: suite, jouees: [] }
    })
  }, [etapes, prochaine, attendues])

  useEffect(() => {
    if (lecture) return ecouter(morceau,
      (p, touches) => modifier({ ...debut, mode: 'ecoute', position: p, touches }),
      () => modifier(debut), position, alerter)
    if (apprendre) {
      signaler(false)
      return connecter(valider, () => signaler(true))
    }
  }, [lecture, apprendre, morceau, valider])

  function cible(p: number) {
    if (!midi && !basse && p % 2 && !attendues(p).length) p--
    const n = prochaine(p)
    return n >= etapes.length ? prochaine(0) : n
  }

  function deplacer(p: number) {
    modifier(apprendre
      ? { ...etat, position: cible(p), jouees: [] }
      : { ...debut, position: p })
  }

  return <div className="studio">
    <main aria-label={morceau.nom}>
      <header className="navigation">
        <Button variant="ghost" size="sm" className="retour" onClick={revenir} autoFocus>
          <ChevronLeft size={16} /> Bibliothèque
        </Button>
        <input aria-label="Aller à la mesure" type="range" min="1" max={mesures.length}
          value={mesure + 1} onChange={e => deplacer(mesures[Number(e.target.value)-1].premiere)} />
        <span>{mesure + 1} / {mesures.length}</span>
      </header>
      <Partition morceau={morceau} position={position} deplacer={deplacer} apprendre={apprendre} />
      <footer>
        <div className="commandes">
          <Button variant={lecture ? "primary" : "default"} aria-pressed={lecture} onClick={() => { alerter(''); modifier(lecture ? debut : { ...debut, position, mode: 'ecoute' }) }}>
            {lecture ? <Square size={14} fill="currentColor"/> : <Play size={14} fill="currentColor"/>}{lecture ? 'Arrêter' : 'Écouter'}
          </Button>
          <Button variant={apprendre ? "primary" : "default"} aria-pressed={apprendre} onClick={() => modifier(apprendre ? debut : {
            ...debut, mode: 'apprentissage', position: cible(lecture ? 0 : position),
          })}>
            <Piano size={16} />Apprendre
          </Button>
        </div>
        {mode === 'termine' && <small role="status">Bloc terminé</small>}
        {apprendre && sansMidi && <small role="status">MIDI indisponible · Utilise le clavier à l’écran</small>}
        {erreur && <small role="alert">{erreur}</small>}
        <Clavier complet={midi}
          gauche={touches.filter(n => n.gauche).map(n => n.hauteur)}
          droite={touches.filter(n => !n.gauche).map(n => n.hauteur)}
          jouer={n => { void sonner(n).catch(() => alerter('Impossible de charger le piano.')); valider(n) }} />
      </footer>
    </main>
  </div>
}
