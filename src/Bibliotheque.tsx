import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { type Famille, familles } from './apercu'
import { minute, type Morceau } from './jeu'
import { ajouter, normaliser } from './collection'
import { sauver, setFavorite } from './stockage'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { exporter } from './pdf'
import Publication from './Publication'
import { ecouter } from './piano'
import { useRaccourcis } from './raccourcis'
import type { Curseur } from './lecture'
import consigne from './transcription.txt?raw'

import { Button } from '@pikoloo/darwin-ui/button'
import { SearchInput } from '@pikoloo/darwin-ui/input'
import { Progress } from '@pikoloo/darwin-ui/progress'
import { Table, TableHead, TableHeaderCell as Th, TableBody, TableCell as Td } from '@pikoloo/darwin-ui/table'
import { ArrowRight, ArrowUpDown, Check, Copy, FolderOpen, Star, Trash2, FileDown, Library, Pencil, Play, Pause, Upload, X } from 'lucide-react'

function Lecture({ active }: { active: boolean }) {
  const Icone = active ? Pause : Play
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

function Progression({ morceau, joue, avancer, lire, alerter, reprise, memoriser }: {
  reprise?: Curseur, memoriser: (id:string, curseur?:Curseur) => void
  morceau: Morceau, joue: boolean, avancer: (p:number)=>void,
  lire: (m:Morceau|null)=>void, alerter: (s:string)=>void
}) {
  const [position, actualiser] = useState(reprise?.temps ?? 0)
  useEffect(() => {
    const depart = reprise ?? {position:0}
    actualiser(depart.temps ?? 0)
    if (!joue) return
    let fini = false
    const lecteur = ecouter(morceau, avancer, () => {
      fini = true
      memoriser(morceau.id)
      avancer(-1)
      lire(null)
    }, { depart, boucler:false, erreur:alerter, horloge:actualiser })
    return () => {
      if (!fini) memoriser(morceau.id, lecteur.curseur())
      lecteur.fermer()
    }
  }, [joue, morceau, avancer, lire, alerter, reprise, memoriser])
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
const ecranMobile = window.matchMedia('(max-width: 640px), (pointer: coarse) and (max-width: 960px)')
const groupes = ['Tous les morceaux', 'Favoris', 'Mes imports']

function DeleteDialog({track, onDelete, onCancel}: {
  track:Morceau, onDelete:()=>void, onCancel:()=>void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  async function remove() {
    if (saving) return
    setSaving(true)
    try {
      await invoke('delete_track', {id:track.id, previous:track.nom})
      onDelete()
    } catch (e) {
      setError(String(e))
      setSaving(false)
    }
  }
  return <dialog className="rename" ref={dialog} aria-labelledby="delete-title" aria-describedby="delete-info"
    onCancel={e=>{e.preventDefault(); if (!saving) onCancel()}}>
    <form onSubmit={e=>{e.preventDefault(); void remove()}}>
      <h1 id="delete-title">Supprimer « {track.nom} » ?</h1>
      <p id="delete-info">Les fichiers seront déplacés dans la corbeille locale <code>tracks/.trash/</code>.
        Le site sera mis à jour à la prochaine publication.</p>
      {error && <small role="alert">{error}</small>}
      <div>
        <Button type="button" disabled={saving} onClick={onCancel}>Annuler</Button>
        <Button type="submit" className="supprimer" disabled={saving}>Supprimer</Button>
      </div>
    </form>
  </dialog>
}

function RenameDialog({track, tracks, onSave, onCancel}: {
  track:Morceau, tracks:Morceau[], onSave:(title:string)=>void, onCancel:()=>void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState(track.nom)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const name = title.trim()
  const duplicate = tracks.some(m=>m.id!==track.id && normaliser(name)===normaliser(m.nom))
  const disabled = !name || name===track.nom || duplicate || saving
  useEffect(() => {
    dialog.current?.showModal()
    input.current?.select()
  },[])
  async function save() {
    if (disabled) return
    setSaving(true)
    try {
      await invoke('rename_track',{id:track.id,previous:track.nom,title:name})
      onSave(name)
    } catch (e) {
      setError(String(e))
      setSaving(false)
    }
  }
  return <dialog className="rename" ref={dialog} aria-labelledby="rename-title"
    onCancel={e=>{e.preventDefault(); if (!saving) onCancel()}}>
    <form onSubmit={e=>{e.preventDefault(); void save()}}>
      <h1 id="rename-title">Renommer le morceau</h1>
      <input ref={input} aria-label="Nouveau titre" value={title} maxLength={255} disabled={saving}
        onChange={e=>{setTitle(e.target.value); setError('')}} required />
      {(duplicate || error) && <small role="alert">{duplicate ? 'Un morceau porte déjà ce titre.' : error}</small>}
      <div>
        <Button type="button" disabled={saving} onClick={onCancel}>Annuler</Button>
        <Button type="submit" variant="primary" disabled={disabled}>Renommer</Button>
      </div>
    </form>
  </dialog>
}

export default function Bibliotheque({ dansProjet, alerte, etudes: initiales, imports, enregistrer, ouverte, travailler }: Props) {
  const desktop = isTauri()
  const [etudes, setEtudes] = useState(initiales)
  const [deleting, setDeleting] = useState<Morceau|null>(null)
  const [editing, setEditing] = useState<Morceau|null>(null)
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
  const [mobile, modeMobile] = useState(() => !desktop && ecranMobile.matches)
  useEffect(() => {
    if (desktop) return
    const adapter = () => {
      modeMobile(ecranMobile.matches)
      // Ne pas conserver une recherche ou une famille devenue invisible.
      if (ecranMobile.matches) {
        filtrer(groupes[0])
        rechercher('')
      }
    }
    ecranMobile.addEventListener('change', adapter)
    return () => ecranMobile.removeEventListener('change', adapter)
  }, [desktop])
  const [favoris, marquer] = useState(()=>[...etudes,...imports].filter(m=>m.favorite).map(m=>m.id))
  const [selection, choisir] = useState<Morceau | undefined>(etudes[0] ?? imports[0])
  const [lecture, lire] = useState<Morceau | null>(null)
  const [pas, avancer] = useState(-1)
  const [pauses, modifierPauses] = useState(() => new Map<string, Curseur>())
  const memoriser = useCallback((id:string, curseur?:Curseur) => {
    modifierPauses(avant => {
      const suite = new Map(avant)
      if (curseur) suite.set(id, curseur)
      else suite.delete(id)
      return suite
    })
  }, [])
  const [triAuPointeur, pointerTri] = useState(false)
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
    (f === 'Favoris' && favoris.includes(m.id)) || (f === 'Mes imports' && imports.includes(m))
  const visibles = tous.filter(m => correspond(m, filtre) && normaliser(m.nom + ' ' + m.famille).includes(normaliser(texte)))
  if (ordre === 'nom') visibles.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
  if (ordre === 'type') visibles.sort((a, b) =>
    familles.indexOf(a.famille) - familles.indexOf(b.famille) || a.nom.localeCompare(b.nom, 'fr'))
  if (ordre === 'court' || ordre === 'long') visibles.sort((a,b) => (a.jeu.duree - b.jeu.duree) * (ordre === 'court' ? 1 : -1))
  const actif = selection && visibles.includes(selection) ? selection : visibles[0]

  useEffect(() => { if (liste.current) liste.current.scrollTop = 0 }, [filtre, texte, ordre])

  function basculerLecture(m: Morceau) {
    alerter('')
    choisir(m)
    if (lecture !== m) avancer(pauses.get(m.id)?.position ?? 0)
    lire(lecture === m ? null : m)
  }

  function selectionner(m: Morceau) {
    if (m === actif) return
    lire(null)
    choisir(m)
  }

  useRaccourcis(ouverte && !menu, e => {
    if (e.key === 'Escape' && lecture) {
      lire(null)
      return
    }
    if (!actif) return
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      const pas = e.key === 'ArrowDown' ? 1 : -1
      const index = Math.max(0, Math.min(visibles.length - 1, visibles.indexOf(actif) + pas))
      selectionner(visibles[index])
      const ligne = liste.current?.querySelector('tbody')?.rows[index]
      ligne?.focus({preventScroll:true})
      ligne?.scrollIntoView({block:'nearest'})
      return
    }
    if (e.key !== ' ' && e.key !== 'Enter') return
    if (e.target instanceof Element && e.target.closest('button:not(.ecouter, .disque), a')) return
    e.preventDefault()
    if (e.repeat) return
    if (e.key === 'Enter') ouvrir(actif)
    else basculerLecture(actif)
  })

  function ouvrir(m: Morceau) {
    lire(null)
    choisir(m)
    travailler(m)
  }

  async function favori(track:Morceau) {
    if (!dansProjet || chargement) return
    const id = track.id
    const ajout = !favoris.includes(id)
    charger(true)
    alerter('')
    try {
      await setFavorite(track, ajout)
      if (!ajout && filtre === 'Favoris' && lecture?.id === id) lire(null)
      marquer(ids=>ajout ? [...ids,id] : ids.filter(f=>f!==id))
    } catch (e) { alerter(String(e)) }
    finally { charger(false) }
  }

  function deleted(track:Morceau) {
    const autre = (m:Morceau) => m.id !== track.id
    if (selection?.id === track.id) choisir(undefined)
    if (imports.includes(track)) enregistrer(imports.filter(autre))
    else setEtudes(etudes.filter(autre))
    marquer(ids => ids.filter(id => id !== track.id))
    memoriser(track.id)
    setDeleting(null)
    informer('Morceau déplacé dans la corbeille locale')
  }

  function renamed(track:Morceau, title:string) {
    const updated = {...track,nom:title}
    const replace = (m:Morceau)=>m.id===track.id ? updated : m
    if (imports.includes(track)) enregistrer(imports.map(replace))
    else setEtudes(etudes.map(replace))
    choisir(updated)
    if (!normaliser(title+' '+track.famille).includes(normaliser(texte))) rechercher('')
    setEditing(null)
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

  return <div className="bibliotheque" data-mobile={mobile} hidden={!ouverte}>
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
        {desktop && !dansProjet && <Button onClick={linkProject}>
          <FolderOpen size={16}/> Lier le projet
        </Button>}
        {dansProjet && <>
          {desktop && navigator.platform.startsWith('Mac') &&
            <Publication etudes={etudes} imports={imports} favoris={favoris} disabled={chargement}/>}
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
                <label data-pointeur={triAuPointeur}>Titre <ArrowUpDown size={13}/>
                  <select aria-label="Trier les morceaux" value={ordre} onChange={e => trier(e.target.value)}
                    onPointerDown={() => pointerTri(true)} onBlur={() => pointerTri(false)}
                    onKeyDown={() => pointerTri(false)}>
                    <option value="defaut">Ordre par défaut</option><option value="nom">Titre A–Z</option>
                    {(mobile || ordre === 'type') && <option value="type">Type de morceau</option>}
                    <option value="court">Durée croissante</option><option value="long">Durée décroissante</option>
                  </select>
                </label>
              </Th>
              <Th className="famille">Famille</Th>
              <Th className="dessin">Aperçu</Th>
              <Th className="duree">Durée</Th>
            </tr>
          </TableHead>
          <TableBody>
            {visibles.map(m => {
              const joue = m === lecture
              return <tr key={m.id} className="piste" tabIndex={-1} data-famille={m.famille}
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
                aria-current={actif === m} onClick={() => selectionner(m)}>
                <Td className="lecture">
                  <Button.Icon variant="ghost" className="ecouter" aria-label={(joue ? 'Mettre en pause ' : pauses.has(m.id) ? 'Reprendre ' : 'Écouter ') + m.nom}
                    onClick={e => { e.stopPropagation(); basculerLecture(m) }}><Lecture active={joue} /></Button.Icon>
                </Td>
                <Td>
                  <button className="nom" title={m.nom} onClick={() => ouvrir(m)}>
                    {m.nom}
                    <span className="mobile">{m.famille}</span>
                  </button>
                </Td>
                <Td className="famille"><i/>{m.famille}</Td>
                <Td className="dessin"><Motif morceau={m} pas={joue ? pas : pauses.get(m.id)?.position ?? -1}/></Td>
                <Td className="duree">{minute(m.jeu.duree)}</Td>
              </tr>
            })}
          </TableBody>
        </Table>
        {!visibles.length && <div className="vide">{texte ? 'Aucun résultat' : filtre === 'Favoris'
          ? dansProjet ? 'Fais un clic droit sur un morceau pour l’ajouter aux favoris.' : 'Aucun favori publié.'
          : dansProjet ? 'Importe une partition MusicXML ou un fichier MIDI.' : 'Aucun morceau dans cette famille.'}</div>}
      </div>
      {actif && <div className="lecteur" data-famille={actif.famille}>
        <Button.Icon variant="primary" className="disque" aria-label={lecture ? 'Mettre en pause la lecture' : pauses.has(actif.id) ? 'Reprendre la lecture' : 'Lire le morceau'} onClick={() => basculerLecture(actif)}>
          <Lecture active={!!lecture} />
        </Button.Icon>
        <div className="details"><strong>{actif.nom}</strong>
          <span>{imports.includes(actif) ? <select className="classement" aria-label={'Famille de '+actif.nom}
            disabled={chargement} value={actif.famille} onChange={e=>void deplacer(actif,e.target.value as Famille)}>
            {familles.map(f=><option key={f}>{f}</option>)}
          </select> : actif.famille} · {actif.mesures.length} {actif.mesures.length === 1 ? 'mesure' : 'mesures'}</span>
        </div>
        <Progression key={actif.id} morceau={actif} joue={lecture === actif}
          avancer={avancer} lire={lire} alerter={alerter} reprise={pauses.get(actif.id)} memoriser={memoriser}/>
        <Button variant="primary" className="travailler" onClick={() => ouvrir(actif)}>Travailler <ArrowRight size={16}/></Button>
      </div>}
      {info && <div role="status" className="info-pdf">{info}</div>}
      {erreur && !fenetre.current?.open && <small role="alert">{erreur}</small>}
    </main>
    {menu && <div className="menu-piste" ref={panneau} role="menu" aria-label={menu.m.nom}
      style={{left:Math.max(6,Math.min(menu.x,window.innerWidth-284)),
        top:Math.max(6,Math.min(menu.y,window.innerHeight-(dansProjet ? 176 : 59)))}}
      onContextMenu={e=>e.preventDefault()}
      onKeyDown={e=>{
        if (e.key==='Escape' || e.key==='Tab') ouvrirMenu(null)
        if (e.key==='ArrowDown' || e.key==='ArrowUp') {
          e.preventDefault()
          const boutons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
          const index = boutons.findIndex(b=>b===document.activeElement)
          const delta = e.key==='ArrowDown' ? 1 : -1
          boutons[(index+delta+boutons.length)%boutons.length]?.focus()
        }
      }}>
      {dansProjet && <button role="menuitem" disabled={chargement} onClick={()=>{
        lire(null); setEditing(menu.m); ouvrirMenu(null)
      }}>
        <Pencil size={16}/>Renommer
      </button>}
      {dansProjet && <button role="menuitem" disabled={chargement} onClick={()=>{void favori(menu.m);ouvrirMenu(null)}}>
        <Star size={16}/>{favoris.includes(menu.m.id) ? 'Retirer des favoris' : 'Ajouter aux favoris'}
      </button>}
      <button role="menuitem" disabled={exportation} onClick={()=>void pdf(menu.m)}>
        <FileDown size={16}/>Exporter la partition en PDF
      </button>
      {dansProjet && <button role="menuitem" className="supprimer" disabled={chargement} onClick={()=>{
        if (lecture === menu.m) lire(null)
        alerter(''); setDeleting(menu.m); ouvrirMenu(null)
      }}>
        <Trash2 size={16}/>Supprimer
      </button>}
    </div>}
    {dansProjet && deleting && <DeleteDialog track={deleting}
      onDelete={()=>deleted(deleting)} onCancel={()=>setDeleting(null)} />}
    {dansProjet && editing && <RenameDialog track={editing} tracks={tous}
      onSave={title=>renamed(editing,title)} onCancel={()=>setEditing(null)} />}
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
        <p>Colle le prompt dans ton assistant IA avec le MP3, puis importe uniquement les fichiers MIDI et MusicXML obtenus.</p>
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
