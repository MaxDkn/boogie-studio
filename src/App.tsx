import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { formatEcran, formatStandard, type Morceau, type Note } from './jeu'
import { basculerMarqueur, suiteApprentissage, type Curseur, type Reperage } from './lecture'
import { connecter, ecouter, sonner } from './piano'
import Bibliotheque from './Bibliotheque'
import { PartitionMidi } from './Partition'
import PartitionXml from './PartitionXml'
import { prechargerVerovio } from './musicxml'
import Clavier from './Clavier'

import { Button } from '@pikoloo/darwin-ui/button'
import { ChevronLeft, Piano, Play, Pause, Repeat2 } from 'lucide-react'

type Etat = {
  mode: 'repos' | 'ecoute' | 'apprentissage' | 'termine'
  position: number
  jouees: number[]
  touches?: Note[]
  depart?: Curseur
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

function Partition({morceau, position, deplacer, apprendre, marqueurs, marquer}: Reperage & {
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
  const props = {morceau,position,deplacer,format,marqueurs,marquer}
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
  const [marqueurs, placer] = useState<number[]>([])
  const boucle = marqueurs.length === 2 ? marqueurs : undefined
  const lecteur = useRef<ReturnType<typeof ecouter> | null>(null)
  const [sansMidi, signaler] = useState(false)
  const { mode, position, jouees, depart } = etat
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
      const suite = suiteApprentissage(p, prochaine(p + 1), etapes.length, marqueurs, prochaine)
      if (suite >= etapes.length) return { ...debut, mode: 'termine' }
      return { ...etape, position: suite, jouees: [] }
    })
  }, [etapes, prochaine, attendues, marqueurs])

  useEffect(() => {
    if (!lecture || !depart) return
    const audio = ecouter(morceau,
      (p, touches) => modifier(e => e.depart === depart && e.mode === 'ecoute' ? { ...e, position:p, touches } : e),
      () => modifier(debut), { depart, marqueurs:boucle, erreur:alerter })
    lecteur.current = audio
    return () => { audio.fermer(); lecteur.current = null }
  }, [lecture, depart, morceau, boucle])

  const entreeMidi = useEffectEvent(valider)

  useEffect(() => {
    if (!apprendre) return
    signaler(false)
    return connecter(entreeMidi, () => signaler(true))
  }, [apprendre])

  function cible(p: number) {
    if (!midi && !basse && p % 2 && !attendues(p).length) p--
    const n = prochaine(p)
    return n >= etapes.length ? Math.min(prochaine(0), etapes.length-1) : n
  }

  function deplacer(p: number) {
    if (lecture) modifier({ ...debut, mode:'ecoute', position:p, depart:{position:p} })
    else if (apprendre) modifier({ ...etat, position:cible(p), jouees:[] })
    else modifier({ ...debut, position:p })
  }

  function marquer(p:number) {
    const nouveaux = basculerMarqueur(marqueurs, p)
    if (nouveaux === marqueurs) return
    placer(nouveaux)
    if (nouveaux.length === 2 && (position < nouveaux[0] || position > nouveaux[1])) {
      deplacer(nouveaux[0])
    } else if (lecture && (boucle || nouveaux.length === 2)) {
      const reprise = lecteur.current?.curseur() ?? {position}
      modifier({ ...etat, position:reprise.position, depart:reprise })
    }
  }

  function basculerLecture() {
    alerter('')
    const reprise = lecteur.current?.curseur() ?? depart ?? {position}
    modifier({ ...debut, mode:lecture ? 'repos' : 'ecoute', position:reprise.position, depart:reprise })
  }

  function basculerApprentissage() {
    if (apprendre) modifier({ ...etat, mode:'repos' })
    else modifier({ ...debut, mode:'apprentissage', position:cible(position), jouees })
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
        {marqueurs.length > 0 && <div className="bornes" role="group" aria-label="Marqueurs">
          {marqueurs.length === 2 && <Repeat2 size={16} aria-label="Boucle active" />}
          {marqueurs.map((p,i) => <button key={p}
            title="Aller au marqueur · Clic droit pour le retirer"
            onClick={() => deplacer(p)} onContextMenu={e => { e.preventDefault(); marquer(p) }}>
            {'AB'[i]} · {etapes[p].mesure+1}
          </button>)}
        </div>}
      </header>
      <Partition morceau={morceau} position={position} deplacer={deplacer} apprendre={apprendre} marqueurs={marqueurs} marquer={marquer} />
      <footer>
        <div className="commandes">
          <Button variant={lecture ? "primary" : "default"} aria-pressed={lecture} onClick={basculerLecture}>
            {lecture ? <Pause size={14} fill="currentColor"/> : <Play size={14} fill="currentColor"/>}
            {lecture ? 'Pause' : depart ? 'Reprendre' : 'Écouter'}
          </Button>
          <Button variant={apprendre ? "primary" : "default"} aria-pressed={apprendre} title={apprendre ? "Mettre l’apprentissage en pause" : "Apprendre à partir de la note sélectionnée"} onClick={basculerApprentissage}>
            {apprendre ? <Pause size={15} fill="currentColor"/> : <Piano size={16} />}Apprendre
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
