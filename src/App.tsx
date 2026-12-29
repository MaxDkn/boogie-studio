import { type CSSProperties, useMemo, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { formatEcran, formatStandard, type Morceau } from './jeu'
import { basculerMarqueur, exercice, type Reperage } from './lecture'
import { connecter, ecouter, sonner } from './piano'
import Bibliotheque from './Bibliotheque'
import { PartitionMidi } from './Partition'
import PartitionXml from './PartitionXml'
import { partitionAffichee } from './notation'
import { prechargerVerovio } from './musicxml'
import Clavier from './Clavier'
import { useRaccourcis } from './raccourcis'

import { Button } from '@pikoloo/darwin-ui/button'
import { ChevronLeft, Play, Pause } from 'lucide-react'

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
  const xml = useMemo(() => partitionAffichee(morceau), [morceau])
  const props = {morceau,position,deplacer,format,marqueurs,marquer}
  return <div ref={cadre} className="feuille">
    {xml
      ? <PartitionXml xml={xml} {...props} apprendre={apprendre} />
      : <PartitionMidi {...props} />}
  </div>
}

function Atelier({ morceau, revenir }: { morceau: Morceau, revenir: () => void }) {
  const { mesures, jeu:{etapes} } = morceau
  const { complet, debut, attendues, pause, valider } = useMemo(() => exercice(morceau), [morceau])
  const [erreur, alerter] = useState('')
  const [etat, modifier] = useState(debut)
  const [marqueurs, placer] = useState<number[]>([])
  const boucle = marqueurs.length === 2 ? marqueurs : undefined
  const lecteur = useRef<ReturnType<typeof ecouter> | null>(null)
  const { mode, position, jouees, depart } = etat
  const lecture = mode === 'ecoute'
  const actionLecture = lecture ? 'Pause' : depart ? 'Reprendre' : 'Écouter'
  const mesure = etapes[position].mesure
  const touches = lecture ? etat.touches ?? [] : attendues(position).filter(n => !jouees.includes(n.hauteur))

  function jouer(n:number, clavier = false) {
    modifier(e => valider(e, n, marqueurs, clavier))
  }

  useEffect(() => {
    if (!lecture || !depart) return
    const audio = ecouter(morceau,
      (p, touches) => modifier(e => e.depart === depart && e.mode === 'ecoute' ? { ...e, position:p, touches } : e),
      () => modifier(debut), { depart, marqueurs:boucle, erreur:alerter })
    lecteur.current = audio
    return () => { audio.fermer(); lecteur.current = null }
  }, [lecture, depart, morceau, boucle, debut])

  const entreeMidi = useEffectEvent((n:number) => {
    if (!lecture) jouer(n)
  })
  useEffect(() => connecter(entreeMidi), [])

  function deplacer(p:number) {
    const cible = { position:p }
    modifier(lecture ? { ...debut, mode:'ecoute', position:p, depart:cible } : pause(cible))
  }

  function marquer(p:number) {
    const nouveaux = basculerMarqueur(marqueurs, p)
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
    if (lecture) modifier(pause(lecteur.current?.curseur() ?? {position}))
    else {
      const reprise = depart ?? {position:0}
      modifier({ ...debut, mode:'ecoute', position:reprise.position, depart:reprise })
    }
  }

  useRaccourcis(true, e => {
    if (e.key !== ' ' && e.key !== 'Escape') return
    e.preventDefault()
    if (e.repeat) return
    if (e.key === 'Escape') revenir()
    else basculerLecture()
  })

  return <div className="studio">
    <main aria-label={morceau.nom}>
      <header className="navigation">
        <Button variant="ghost" size="sm" className="retour" title="Bibliothèque (Échap)" aria-keyshortcuts="Escape" onClick={revenir}>
          <ChevronLeft size={16} /><span>Bibliothèque</span>
        </Button>
        <Button size="sm" className="ecoute" variant={lecture ? "primary" : "default"}
          aria-pressed={lecture} title={actionLecture+' (Espace)'} aria-keyshortcuts="Space" onClick={basculerLecture}>
          {lecture ? <Pause size={14} fill="currentColor"/> : <Play size={14} fill="currentColor"/>}
          <span>{actionLecture}</span>
        </Button>
        <input aria-label="Aller à la mesure" type="range" min="1" max={mesures.length}
          style={{'--avance': (100 * mesure / Math.max(1, mesures.length-1)) + '%'} as CSSProperties}
          value={mesure + 1} onChange={e => deplacer(mesures[Number(e.target.value)-1].premiere)} />
        <span>{mesure + 1} / {mesures.length}</span>
      </header>
      <Partition morceau={morceau} position={position} deplacer={deplacer} apprendre={!lecture} marqueurs={marqueurs} marquer={marquer} />
      <footer>
        {erreur && <small role="alert">{erreur}</small>}
        <Clavier complet={complet}
          gauche={touches.filter(n => n.gauche).map(n => n.hauteur)}
          droite={touches.filter(n => !n.gauche).map(n => n.hauteur)}
          jouer={(n, clavier) => { void sonner(n).catch(() => alerter('Impossible de charger le piano.')); jouer(n, clavier) }} />
      </footer>
    </main>
  </div>
}
