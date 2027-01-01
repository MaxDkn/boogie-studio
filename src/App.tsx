import { type CSSProperties, type MouseEvent, useMemo, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { formatEcran, formatStandard, type Morceau } from './jeu'
import { basculerMarqueur, exercice, toleranceAccord, type Reperage } from './lecture'
import { isTauri } from '@tauri-apps/api/core'
import { contexte, connecter, ecouter, sonner } from './piano'
import Bibliotheque from './Bibliotheque'
import { PartitionMidi } from './Partition'
import PartitionXml from './PartitionXml'
import { partitionAffichee } from './notation'
import { prechargerVerovio } from './musicxml'
import Clavier from './Clavier'
import { useRaccourcis } from './raccourcis'

import { Button } from '@pikoloo/darwin-ui/button'
import { ChevronLeft, Hand, Play, Pause } from 'lucide-react'

const ecranMobile = window.matchMedia('(max-width: 640px), (pointer: coarse) and (max-width: 960px)')

type Props = {etudes:Morceau[], imports:Morceau[], dansProjet:boolean, alerte:string}
export default function App({ etudes, imports: initiaux, dansProjet, alerte }: Props) {
  const [mobile, modeMobile] = useState(() => !isTauri() && ecranMobile.matches)
  useEffect(() => {
    if (isTauri()) return
    const adapter = () => modeMobile(ecranMobile.matches)
    ecranMobile.addEventListener('change', adapter)
    return () => ecranMobile.removeEventListener('change', adapter)
  }, [])
  const [imports, enregistrer] = useState(initiaux)
  const [selection, choisir] = useState<Morceau | null>(null)
  useEffect(() => { void prechargerVerovio() }, [])

  return <>
    <Bibliotheque mobile={mobile} dansProjet={dansProjet} alerte={alerte} etudes={etudes} imports={imports} enregistrer={enregistrer}
      ouverte={!selection} travailler={choisir} />
    {selection && <Atelier mobile={mobile} morceau={selection} revenir={() => choisir(null)} />}
  </>
}

function Partition({appuyer, morceau, position, deplacer, droiteSeule, marqueurs, marquer}: Reperage & {
  appuyer?: (e:MouseEvent<HTMLDivElement>)=>void, morceau:Morceau, position:number, deplacer:(p:number)=>void, droiteSeule:boolean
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
  const props = {morceau,position,deplacer,format,marqueurs,marquer,droiteSeule}
  return <div ref={cadre} className="feuille" onClickCapture={appuyer}>
    {xml
      ? <PartitionXml xml={xml} {...props} />
      : <PartitionMidi {...props} />}
  </div>
}

function Atelier({ mobile, morceau, revenir }: { mobile:boolean, morceau: Morceau, revenir: () => void }) {
  const { mesures, jeu:{etapes} } = morceau
  const ensemble = useMemo(() => exercice(morceau), [morceau])
  const droite = useMemo(() => exercice(morceau, true), [morceau])
  const [droiteSeule, choisirDroite] = useState(false)
  const { complet, debut, attendues, pause, valider } = droiteSeule ? droite : ensemble
  const [erreur, alerter] = useState('')
  const [etat, modifier] = useState(debut)
  const [marqueurs, placer] = useState<number[]>([])
  const boucle = marqueurs.length === 2 ? marqueurs : undefined
  const lecteur = useRef<ReturnType<typeof ecouter> | null>(null)
  const { mode, position, jouees, depart } = etat
  const lecture = mode === 'ecoute'
  const actionLecture = lecture ? 'Pause' : depart ? 'Reprendre' : 'Écouter'
  const mesure = etapes[position].mesure
  const touches = lecture
    ? (etat.touches ?? []).filter(n => !droiteSeule || !n.gauche)
    : attendues(position).filter(n => !jouees.includes(n.hauteur))

  function changerMains() {
    choisirDroite(!droiteSeule)
    if (!lecture) {
      const suivant = droiteSeule ? ensemble : droite
      modifier(suivant.pause(depart ?? {position}, marqueurs))
    }
  }

  function jouer(n:number, enfoncee:boolean) {
    const instant = performance.now()
    modifier(e => valider(e, n, marqueurs, enfoncee, instant))
  }

  // Réafficher toutes les touches à jouer dès qu’un accord incomplet expire.
  const attaque = etat.premiereAttaque
  useEffect(() => {
    if (attaque === undefined) return
    const timer = window.setTimeout(() => {
      modifier(e => e.premiereAttaque === attaque ? {...e, jouees:[], premiereAttaque:undefined} : e)
    }, Math.ceil(attaque + toleranceAccord - performance.now()) + 1)
    return () => window.clearTimeout(timer)
  }, [attaque])

  const terminer = useEffectEvent(() => modifier(debut))
  useEffect(() => {
    if (!lecture || !depart) return
    const audio = ecouter(morceau,
      (p, touches) => modifier(e => e.depart === depart && e.mode === 'ecoute' ? { ...e, position:p, touches } : e),
      terminer, { depart, marqueurs:boucle, erreur:alerter })
    lecteur.current = audio
    return () => { audio.fermer(); lecteur.current = null }
  }, [lecture, depart, morceau, boucle])

  useEffect(() => {
    lecteur.current?.reglerMains(droiteSeule)
  }, [droiteSeule, lecture, depart, morceau, boucle])

  const entreeMidi = useEffectEvent((n:number, enfoncee:boolean) => {
    if (!lecture) jouer(n, enfoncee)
  })
  useEffect(() => connecter(entreeMidi), [])

  function deplacer(p:number, points=marqueurs) {
    const cible = { position:p }
    modifier(lecture ? { ...debut, mode:'ecoute', position:p, depart:cible } : pause(cible,points))
  }

  function marquer(p:number) {
    const nouveaux = basculerMarqueur(marqueurs, p)
    placer(nouveaux)
    if (nouveaux.length === 2 && (position < nouveaux[0] || position > nouveaux[1])) {
      deplacer(nouveaux[0],nouveaux)
    } else if (lecture && (boucle || nouveaux.length === 2)) {
      const reprise = lecteur.current?.curseur() ?? {position}
      modifier({ ...etat, position:reprise.position, depart:reprise })
    }
  }

  function basculerLecture() {
    alerter('')
    if (lecture) modifier(pause(lecteur.current?.curseur() ?? {position},marqueurs))
    else {
      const reprise = depart ?? {position:0}
      modifier({ ...debut, mode:'ecoute', position:reprise.position, depart:reprise })
    }
  }

  const appui = useRef<{timer:number, x:number, y:number, cible?:string} | null>(null)
  function annulerAppui() {
    if (appui.current) window.clearTimeout(appui.current.timer)
    appui.current = null
  }
  useEffect(() => annulerAppui, [mobile, lecture])

  function appuyer(e:MouseEvent<HTMLDivElement>) {
    e.stopPropagation()
    const {clientX:x, clientY:y} = e
    const precedent = appui.current
    annulerAppui()
    const cible = (e.target as Element).closest<HTMLElement>('[data-marqueur]')?.dataset.marqueur
    if (precedent && Math.hypot(x-precedent.x, y-precedent.y) <= 24) {
      let p = precedent.cible ?? cible
      // Sur les petites portées, tolérer un appui entre deux colonnes de notes.
      if (p == null) {
        let distance = 18
        for (const note of e.currentTarget.querySelectorAll<HTMLElement>('[data-marqueur]')) {
          const rect = note.getBoundingClientRect()
          const dx = Math.abs(x - (rect.left + rect.right)/2)
          if (y >= rect.top && y <= rect.bottom && dx < distance) {
            distance = dx
            p = note.dataset.marqueur
          }
        }
      }
      if (p != null) marquer(Number(p))
      return
    }
    // Déverrouiller le son pendant le geste utilisateur, avant le délai du double appui.
    if (!lecture) contexte()
    const timer = window.setTimeout(() => {
      appui.current = null
      basculerLecture()
    }, 270)
    appui.current = {timer,x,y,cible}
  }

  useRaccourcis(true, e => {
    if (e.key !== ' ' && e.key !== 'Escape') return
    e.preventDefault()
    if (e.repeat) return
    if (e.key === 'Escape') revenir()
    else basculerLecture()
  })

  return <div className="studio">
    <main aria-label={morceau.nom} onContextMenuCapture={annulerAppui}
      onPointerDownCapture={e => { if (!(e.target as Element).closest('.feuille')) annulerAppui() }}>
      <header className="navigation">
        <Button variant="ghost" size="sm" className="retour" title="Bibliothèque (Échap)" aria-keyshortcuts="Escape" onClick={revenir}>
          <ChevronLeft size={16} /><span>Bibliothèque</span>
        </Button>
        <Button variant="ghost" size="sm" className="mains" disabled={!droite.disponible}
          aria-label="Main droite seule" aria-pressed={droiteSeule} onClick={changerMains}
          title={!droite.disponible ? 'Aucune note de main droite' : droiteSeule ? 'Travailler les deux mains' : 'Travailler la main droite seule'}>
          {!droiteSeule && <Hand aria-hidden="true" size={17} className="main-gauche" />}
          <Hand aria-hidden="true" size={droiteSeule ? 21 : 17} />
        </Button>
        {!mobile && <Button size="sm" className="ecoute" variant={lecture ? "primary" : "default"}
          aria-pressed={lecture} title={actionLecture+' (Espace)'} aria-keyshortcuts="Space" onClick={basculerLecture}>
          {lecture ? <Pause size={14} fill="currentColor"/> : <Play size={14} fill="currentColor"/>}
          <span>{actionLecture}</span>
        </Button>}
        <input aria-label="Aller à la mesure" type="range" min="1" max={mesures.length}
          style={{'--avance': (100 * mesure / Math.max(1, mesures.length-1)) + '%'} as CSSProperties}
          value={mesure + 1} onChange={e => deplacer(mesures[Number(e.target.value)-1].premiere)} />
        <span>{mesure + 1} / {mesures.length}</span>
      </header>
      <Partition appuyer={mobile ? appuyer : undefined} morceau={morceau} position={position} deplacer={deplacer} droiteSeule={droiteSeule} marqueurs={marqueurs} marquer={marquer} />
      <footer>
        {erreur && <small role="alert">{erreur}</small>}
        <Clavier complet={complet}
          gauche={touches.filter(n => n.gauche).map(n => n.hauteur)}
          droite={touches.filter(n => !n.gauche).map(n => n.hauteur)}
          jouer={(n, enfoncee) => {
            jouer(n, enfoncee)
            if (enfoncee) void sonner(n).catch(() => alerter('Impossible de charger le piano.'))
          }} />
      </footer>
    </main>
  </div>
}
