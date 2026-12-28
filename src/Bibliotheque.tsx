import { memo, useEffect, useRef, useState } from 'react'
import { type Famille, familles } from './apercu'
import { minute, type Morceau } from './jeu'
import { ajouter, normaliser } from './collection'
import { sauver } from './stockage'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { exporter } from './pdf'
import { ecouter } from './piano'
import consigne from './transcription.txt?raw'

import { Button } from '@pikoloo/darwin-ui/button'
import { SearchInput } from '@pikoloo/darwin-ui/input'
import { Progress } from '@pikoloo/darwin-ui/progress'
import { Table, TableHead, TableHeaderCell as Th, TableBody, TableCell as Td } from '@pikoloo/darwin-ui/table'
import { ArrowRight, ArrowUpDown, ChevronRight, Check, Copy, FolderOpen, Star, FileDown, Library, Play, Square, Upload, X } from 'lucide-react'

function Lecture({ active }: { active: boolean }) {
  const Icone = active ? Square : Play
  return <Icone size={15} strokeWidth={1.5} fill="currentColor" />
}

const Motif = memo(function Motif({ morceau, pas }: { morceau: Morceau, pas: number }) {
  const basse = morceau.famille === 'Basses'
  const etude = morceau.origine==='catalogue' || morceau.origine==='json'
  const debut = pas < 0 ? 0 : pas - pas % 32
  const groupes = morceau.jeu.etapes.slice(debut,debut+32).map(e => e.notes
    .filter(n => !etude || n.gauche === basse).map(n => n.hauteur))
  const min = Math.min(...groupes.flat(), 90)
  const max = Math.max(...groupes.flat(), 0)
  const largeur = 192 / Math.min(32, morceau.jeu.etapes.length)
  return <svg className="motif" viewBox="0 0 192 34" preserveAspectRatio="none" aria-hidden="true">
    {groupes.map((g, i) => <g key={i} opacity={pas < 0 || debut + i <= pas ? 1 : .28}>
      {g.map(n => <rect key={n} x={i * largeur} y={15 - (n - (max + min) / 2) * 28 / Math.max(12, max - min)}
        width={largeur - 1.4} height={3.5} rx=".85" fill="currentColor" />)}
    </g>)}
  </svg>
})

function Progression({ morceau, joue, avancer, lire, alerter }: {
  morceau: Morceau, joue: boolean, avancer: (p:number)=>void,
  lire: (m:Morceau|null)=>void, alerter: (s:string)=>void
}) {
  const [temps, actualiser] = useState(0)
  useEffect(() => {
    actualiser(0)
    if (joue) return ecouter(morceau, avancer, () => lire(null), 0, alerter, actualiser)
  }, [joue, morceau, avancer, lire, alerter])
  const position = joue ? temps : 0
  return <div className="progression">
    <span>{minute(Math.floor(position))}</span>
    <Progress size="sm" value={position} max={morceau.jeu.duree}/>
    <span>{minute(morceau.jeu.duree)}</span>
  </div>
}

type Props = {
  dansProjet:boolean, alerte:string, etudes: Morceau[], imports: Morceau[], enregistrer: (p: Morceau[]) => void
  ouverte: boolean, travailler: (m: Morceau) => void
}
const groupes = ['Tous les morceaux', 'Favoris', 'Mes imports']
function lireFavoris(): string[] {
  try { return JSON.parse(localStorage.getItem('boogie.favoris') || '[]') } catch { return [] }
}

export default function Bibliotheque({ dansProjet, alerte, etudes, imports, enregistrer, ouverte, travailler }: Props) {
  const [menu, ouvrirMenu] = useState<{m:Morceau,x:number,y:number} | null>(null)
  const panneau = useRef<HTMLDivElement>(null)
  const [exportation, enCours] = useState(false)
  const [info, informer] = useState('')
  useEffect(() => {
    if (!info || exportation) return
    const id = window.setTimeout(()=>informer(''),4800)
    return () => window.clearTimeout(id)
  },[info,exportation])
  useEffect(() => {
    if (!menu) return
    const premier = panneau.current?.querySelector('button')
    premier?.focus({preventScroll:true})
    const fermer = () => ouvrirMenu(null)
    const dehors = (e:PointerEvent) => { if (!panneau.current?.contains(e.target as Node)) fermer() }
    document.addEventListener('pointerdown',dehors)
    document.addEventListener('scroll',fermer,true)
    window.addEventListener('resize',fermer)
    window.addEventListener('blur',fermer)
    return () => {
      document.removeEventListener('pointerdown',dehors)
      document.removeEventListener('scroll',fermer,true)
      window.removeEventListener('resize',fermer)
      window.removeEventListener('blur',fermer)
    }
  },[menu])

  async function pdf(m:Morceau) {
    ouvrirMenu(null)
    if (exportation) return
    alerter('')
    enCours(true)
    informer('Préparation du PDF…')
    try { informer(await exporter(m)) }
    catch (e) { informer(''); alerter('Export impossible — '+(e instanceof Error ? e.message : String(e))) }
    finally { enCours(false) }
  }
  const [filtre, filtrer] = useState(groupes[0])
  const [texte, rechercher] = useState('')
  const [favoris, marquer] = useState(lireFavoris)
  const [selection, choisir] = useState(etudes[0])
  const [lecture, lire] = useState<Morceau | null>(null)
  const [pas, avancer] = useState(-1)
  const [ordre, trier] = useState('defaut')
  const [erreur, alerter] = useState(alerte)
  const [copie, indiquerCopie] = useState<'repos'|'ok'|'manuel'>('repos')
  const manuel = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (copie === 'manuel') {
      manuel.current?.focus()
      manuel.current?.select()
    }
    if (copie === 'ok') {
      const fin = window.setTimeout(() => indiquerCopie('repos'), 2500)
      return () => window.clearTimeout(fin)
    }
  }, [copie])

  async function copier() {
    try {
      await navigator.clipboard.writeText(consigne.trim())
      indiquerCopie('ok')
    } catch {
      indiquerCopie('manuel')
      manuel.current?.select()
    }
  }
  const [chargement, charger] = useState(false)
  const fichier = useRef<HTMLInputElement>(null)
  const fenetre = useRef<HTMLDialogElement>(null)
  const liste = useRef<HTMLDivElement>(null)
  const tous = [...imports, ...etudes]
  const correspond = (m: Morceau, f: string) => f === groupes[0] || f === m.famille ||
    (f === 'Favoris' && favoris.includes(m.nom)) || (f === 'Mes imports' && imports.includes(m))
  const visibles = tous.filter(m => correspond(m, filtre) && normaliser(m.nom + ' ' + m.famille).includes(normaliser(texte)))
  if (ordre === 'nom') visibles.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
  if (ordre === 'court' || ordre === 'long') visibles.sort((a,b) => (a.jeu.duree - b.jeu.duree) * (ordre === 'court' ? 1 : -1))
  const actif = visibles.includes(selection) ? selection : visibles[0]

  useEffect(() => { if (liste.current) liste.current.scrollTop = 0 }, [filtre, texte, ordre])

  function basculerLecture(m: Morceau) {
    alerter('')
    choisir(m)
    avancer(0)
    lire(lecture === m ? null : m)
  }
  function ouvrir(m: Morceau) {
    lire(null)
    choisir(m)
    travailler(m)
  }
  function favori(nom: string) {
    const ajout = !favoris.includes(nom)
    const prochain = ajout ? [...favoris, nom] : favoris.filter(f => f !== nom)
    if (filtre === 'Favoris' && lecture?.nom === nom) lire(null)
    marquer(prochain)
    try { localStorage.setItem('boogie.favoris', JSON.stringify(prochain)) }
    catch { alerter('Les favoris seront conservés pour cette session seulement.') }
  }

  async function importer(fichiers: File[]) {
    if (!dansProjet || !fichiers.length || chargement) return
    charger(true)
    alerter('')
    try {
      const nouveaux = await ajouter(fichiers, tous, etudes)
      const ids = new Set(nouveaux.map(m => m.id))
      enregistrer([...nouveaux,...imports.filter(m => !ids.has(m.id))])
      filtrer('Mes imports')
      rechercher('')
      choisir(nouveaux[0])
      informer(nouveaux.length === 1 ? 'Morceau enregistré dans tracks/' : nouveaux.length+' morceaux enregistrés dans tracks/')
      fenetre.current?.close()
    } catch (e) {
      alerter(e instanceof Error ? e.message : String(e))
    } finally { charger(false) }
  }

  async function deplacer(m: Morceau, f: Famille) {
    if (f===m.famille || chargement) return
    lire(null)
    charger(true)
    const nouveau = {...m,famille:f}
    try {
      await sauver([nouveau])
      enregistrer(imports.map(item => item.id===m.id ? nouveau : item))
      choisir(nouveau)
      if (familles.some(nom=>nom===filtre)) filtrer(f)
      alerter('')
    } catch (e) { alerter(String(e)) }
    finally { charger(false) }
  }

  async function linkProject() {
    try {
      if (await invoke<boolean>('link_project')) window.location.reload()
    } catch (e) { alerter(String(e)) }
  }

  function categorie(f: string, i: number) {
    const Icone = [Library, Star, FolderOpen][i]
    return <Button key={f} variant="ghost" size="sm" aria-pressed={filtre === f} data-famille={f}
      onClick={() => { lire(null); filtrer(f); rechercher('') }}>
      {Icone ? <Icone size={17} /> : <i />}
      {f}<span>{tous.filter(m => correspond(m, f)).length}</span>
    </Button>
  }

  return <div className="bibliotheque" hidden={!ouverte}>
    <aside>
      <h2>Bibliothèque</h2>
      <nav>{groupes.slice(0, dansProjet ? 3 : 2).map(categorie)}</nav>
      <h2>Familles</h2>
      <nav>{familles.map((f, i) => categorie(f, i + 3))}</nav>
    </aside>
    <main>
      <header className="outils">
        <h1>{filtre}</h1>
        <SearchInput wrapperClassName="recherche" aria-label="Rechercher" placeholder="Rechercher" value={texte}
          onChange={e => { lire(null); rechercher(e.target.value) }} />
        {isTauri() && !dansProjet && <Button onClick={linkProject}>
          <FolderOpen size={16}/> Lier le projet
        </Button>}
        {dansProjet && <>
          <Button.Icon variant="ghost" aria-label="Afficher les fichiers" title="Afficher les fichiers"
            onClick={() => void invoke('montrer_dossier').catch(e => alerter(String(e)))}><FolderOpen size={16}/></Button.Icon>
          <Button className="importer" disabled={chargement} onClick={() => {
            lire(null); alerter(''); indiquerCopie('repos'); fenetre.current?.showModal()
          }}>
            <Upload size={16}/> Importer
          </Button>
        </>}
      </header>
      <div className="liste" ref={liste}>
        <Table glass>
          <TableHead>
            <tr>
              <Th className="lecture" aria-label="Lecture">{null}</Th>
              <Th>
                <label>Titre <ArrowUpDown size={13}/>
                  <select aria-label="Trier les morceaux" value={ordre} onChange={e => trier(e.target.value)}>
                    <option value="defaut">Ordre par défaut</option><option value="nom">Titre A–Z</option>
                    <option value="court">Durée croissante</option><option value="long">Durée décroissante</option>
                  </select>
                </label>
              </Th>
              <Th className="famille">Famille</Th>
              <Th className="dessin">Aperçu</Th>
              <Th className="duree">Durée</Th>
              <Th className="actions" aria-label="Actions">{null}</Th>
            </tr>
          </TableHead>
          <TableBody>
            {visibles.map(m => {
              const joue = m === lecture
              return <tr key={m.nom} className="piste" data-famille={m.famille}
                onContextMenu={e=>{
                  e.preventDefault()
                  const rect = e.currentTarget.getBoundingClientRect()
                  ouvrirMenu({m,x:e.clientX || rect.left+35,y:e.clientY || rect.top+20})
                }}
                onKeyDown={e=>{
                  if (e.key==='ContextMenu' || (e.shiftKey && e.key==='F10')) {
                    e.preventDefault()
                    const rect = e.currentTarget.getBoundingClientRect()
                    ouvrirMenu({m,x:rect.left+35,y:rect.top+20})
                  }
                }}
                aria-current={actif === m} onClick={() => { if (actif !== m) { lire(null); choisir(m) } }}>
                <Td className="lecture">
                  <Button.Icon variant="ghost" className="ecouter" aria-label={(joue ? 'Arrêter ' : 'Écouter ') + m.nom}
                    onClick={e => { e.stopPropagation(); basculerLecture(m) }}><Lecture active={joue} /></Button.Icon>
                </Td>
                <Td>
                  <button className="nom" title={m.nom} onClick={() => ouvrir(m)}>{m.nom}</button>
                  <span className="mobile">{m.famille}</span>
                </Td>
                <Td className="famille"><i/>{m.famille}</Td>
                <Td className="dessin"><Motif morceau={m} pas={joue ? pas : -1}/></Td>
                <Td className="duree">{minute(m.jeu.duree)}</Td>
                <Td className="actions">
                  <Button.Icon variant="ghost" className="ouvrir" aria-label={'Travailler ' + m.nom} onClick={() => ouvrir(m)}>
                    <ChevronRight size={16} />
                  </Button.Icon>
                </Td>
              </tr>
            })}
          </TableBody>
        </Table>
        {!visibles.length && <div className="vide">{texte ? 'Aucun résultat' : filtre === 'Favoris'
          ? 'Fais un clic droit sur un morceau pour l’ajouter aux favoris.'
          : dansProjet ? 'Importe une partition MusicXML ou un fichier MIDI.' : 'Aucun morceau dans cette famille.'}</div>}
      </div>
      {actif && <div className="lecteur" data-famille={actif.famille}>
        <Button.Icon variant="primary" className="disque" aria-label={lecture ? 'Arrêter la lecture' : 'Lire le morceau'} onClick={() => basculerLecture(actif)}>
          <Lecture active={!!lecture} />
        </Button.Icon>
        <div className="details"><strong>{actif.nom}</strong>
          <span>{imports.includes(actif) ? <select className="classement" aria-label={'Famille de '+actif.nom}
            disabled={chargement} value={actif.famille} onChange={e=>void deplacer(actif,e.target.value as Famille)}>
            {familles.map(f=><option key={f}>{f}</option>)}
          </select> : actif.famille} · {actif.mesures.length} {actif.mesures.length === 1 ? 'mesure' : 'mesures'}</span>
        </div>
        <Progression key={actif.id} morceau={actif} joue={lecture === actif}
          avancer={avancer} lire={lire} alerter={alerter}/>
        <Button variant="primary" className="travailler" onClick={() => ouvrir(actif)}>Travailler <ArrowRight size={16}/></Button>
      </div>}
      {info && <div role="status" className="info-pdf">{info}</div>}
      {erreur && !fenetre.current?.open && <small role="alert">{erreur}</small>}
    </main>
    {menu && <div className="menu-piste" ref={panneau} role="menu" aria-label={menu.m.nom}
      style={{left:Math.max(6,Math.min(menu.x,window.innerWidth-284)),
        top:Math.max(6,Math.min(menu.y,window.innerHeight-101))}}
      onContextMenu={e=>e.preventDefault()}
      onKeyDown={e=>{
        if (e.key==='Escape' || e.key==='Tab') ouvrirMenu(null)
        if (e.key==='ArrowDown' || e.key==='ArrowUp') {
          e.preventDefault()
          const boutons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
          boutons.find(b=>b!==document.activeElement)?.focus()
        }
      }}>
      <button role="menuitem" onClick={()=>{favori(menu.m.nom);ouvrirMenu(null)}}>
        <Star size={16}/>{favoris.includes(menu.m.nom) ? 'Retirer des favoris' : 'Ajouter aux favoris'}
      </button>
      <button role="menuitem" disabled={exportation} onClick={()=>void pdf(menu.m)}>
        <FileDown size={16}/>Exporter la partition en PDF
      </button>
    </div>}
    {dansProjet && <dialog ref={fenetre} aria-labelledby="titre-import" onClose={() => alerter('')}>
      <Button.Icon variant="ghost" className="fermer" aria-label="Fermer" onClick={() => fenetre.current?.close()}><X size={16}/></Button.Icon>
      <h1 id="titre-import">Importer des morceaux</h1>
      <p>Choisis un MIDI, une partition MusicXML ou les deux avec le même nom. Le morceau sera classé dans <code>tracks/</code> par famille.</p>
      {erreur && <p role="alert">{erreur}</p>}
      <Button variant="primary" fullWidth className="fichiers" loading={chargement} loadingText="Import en cours…"
        onClick={() => fichier.current?.click()}><Upload size={16}/>Choisir les fichiers</Button>
      <p className="formats">.mid · .midi · .musicxml · .xml · .mxl · .json</p>
      <section className="depuis-mp3" aria-labelledby="titre-mp3">
        <h3 id="titre-mp3">À partir d’un MP3</h3>
        <p>Colle le prompt dans ton assistant IA avec le MP3, puis importe les deux fichiers obtenus.</p>
        <Button variant="secondary" fullWidth className="copier" onClick={copier}>
          {copie === 'ok' ? <Check size={16}/> : <Copy size={16}/>}
          <span aria-live="polite">{copie === 'ok' ? 'Prompt copié' : 'Copier le prompt'}</span>
        </Button>
        {copie === 'manuel' && <label>Copie le texte sélectionné avec ⌘C ou Ctrl+C.
          <textarea ref={manuel} aria-label="Prompt à copier" readOnly value={consigne.trim()} onFocus={e=>e.target.select()}/>
        </label>}
      </section>
      <input hidden ref={fichier} type="file" multiple accept=".musicxml,.xml,.mxl,.mid,.midi,audio/midi,audio/x-midi,.json,application/json"
        onChange={e => { void importer(Array.from(e.target.files ?? [])); e.target.value = '' }} />
    </dialog>}
  </div>
}
