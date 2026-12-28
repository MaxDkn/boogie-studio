import { familles, catalogue, type Etude, type Famille, type Mesure } from './apercu'
import { type Morceau, type Fiche } from './jeu'
import { ouvrirMidi } from './midi'
import { convertir } from './convertir'
import { graver, lirePartition } from './musicxml'
import { lire, sauver } from './stockage'

import { normaliser, identifier, indication, reunir, estimer } from './classement'
export { normaliser } from './classement'
const id = () => crypto.randomUUID()
const octets = (s:string) => Uint8Array.from(atob(s),c=>c.charCodeAt(0))
export function reconstruire(f:Fiche): Morceau {
  return {...ouvrirMidi(f.nom,octets(f.midi),f.origine==='catalogue'||f.origine==='json'),...f}
}
function hauteur(n: number, min: number, max: number) {
  return Number.isInteger(n) && n >= min && n <= max
}

function mesure(m: Mesure) {
  return m && typeof m.accord === 'string' && m.accord.trim() && m.accord.length <= 8
    && Array.isArray(m.basse) && m.basse.length === 8 && m.basse.every(n => hauteur(n, 36, 64))
    && Array.isArray(m.dessus) && [4, 8].includes(m.dessus.length) && m.dessus.every(accord =>
      Array.isArray(accord) && accord.length <= 6 &&
      accord.every((n, i) => hauteur(n, 60, 84) && (!i || n > accord[i - 1])))
}

function ancien(texte: string): Fiche[] {
  const json = JSON.parse(texte)
  const liste: (Etude | { nom: string, famille: "MIDI", midi: string })[] = Array.isArray(json) ? json : [json]
  if (!liste.length) throw Error('Le fichier est vide.')
  return liste.map((m, i) => {
    if (!m || typeof m.nom !== 'string' || !m.nom.trim() || m.nom.length > 255 || (m.famille !== 'MIDI' && !familles.includes(m.famille)))
      throw Error('Morceau ' + (i + 1) + ' — vérifie le nom et la famille.')
    if (m.famille === 'MIDI') return {id:id(), nom:m.nom.trim(), midi:m.midi, origine:'midi', famille:indication(m.nom) ?? estimer(ouvrirMidi(m.nom,octets(m.midi)).jeu.etapes)}
    if (!Array.isArray(m.mesures) || !m.mesures.length)
      throw Error(m.nom + ' — aucune mesure.')
    const invalide = m.mesures.findIndex(v => !mesure(v))
    if (invalide !== -1) throw Error(m.nom + ' — vérifie la mesure ' + (invalide + 1) + '.')
    if (m.famille !== 'Basses' && !m.mesures.some(v => v.dessus.some(a => a.length)))
      throw Error(m.nom + ' — aucune note à travailler sur la portée du haut.')
    return convertir({ nom: m.nom.trim(), famille: m.famille, mesures: m.mesures, shuffle: m.shuffle === true }, id(), 'json')
  })
}

export async function initialiser(grille:string[]) {
  const avertissements:string[] = []
  let sauvegardes:Fiche[] = []
  let accessible = true
  let dansProjet = false
  try {
    const [fiches, alertes, projet] = await lire()
    sauvegardes=fiches
    dansProjet=projet
    avertissements.push(...alertes)
  } catch (e) { accessible=false; avertissements.push(String(e)) }

  // La grille versionnée reste la référence, même si une ancienne basse est encore en cache.
  const etudes = catalogue(grille).map(e => reconstruire(convertir(e,'studio-basse','catalogue')))
  const imports:Morceau[] = []
  const ajouts:Fiche[] = []
  const titres = new Set(etudes.map(m=>normaliser(m.nom)))
  function charger(f:Fiche, destination:Morceau[]) {
    const titre = normaliser(f.nom)
    if (f.origine==='catalogue' || titres.has(titre)) return
    try {
      destination.push(reconstruire(f))
      titres.add(titre)
    } catch { avertissements.push(f.nom+' — MIDI illisible.') }
  }
  // Les imports personnels priment en cas d’homonymie. Le catalogue livré
  // avec le site est en lecture seule et ne reste pas en cache dans IndexedDB.
  for (const f of sauvegardes) charger(f,imports)
  if (!dansProjet) {
    try {
      const {default:partages} = await import('virtual:morceaux')
      for (const f of partages) charger(f,etudes)
    } catch { avertissements.push('Catalogue du projet indisponible.') }
  }

  try {
    const texte=!dansProjet && localStorage.getItem('boogie.morceaux')
    if (texte) {
      for (const f of ancien(texte)) if (!titres.has(normaliser(f.nom))) {
        imports.push(reconstruire(f))
        ajouts.push(f)
        titres.add(normaliser(f.nom))
      }
    }
  } catch { avertissements.push('Certaines données de l’ancienne bibliothèque sont illisibles.') }
  if (accessible) {
    try { await sauver(ajouts) } catch (e) { avertissements.push(String(e)) }
  }
  return {etudes, imports, alerte:avertissements.join(' · ')}
}

export async function ajouter(fichiers: File[], existants: Morceau[], partages: Morceau[] = []) {
  type Duo = { nom:string, famille?:Famille, partition?: File, son?: File }
  const paires = new Map<string,Duo>()
  const lot:Fiche[] = []
  for (const fichier of fichiers) {
    if (/\.json$/i.test(fichier.name)) {
      try { lot.push(...ancien(await fichier.text())) }
      catch (e) { throw Error(fichier.name+' — '+(e instanceof SyntaxError ? 'JSON illisible.' : (e as Error).message)) }
      continue
    }
    const {nom,famille} = identifier(fichier.name.replace(/\.[^.]+$/,'').trim())
    if (!nom || !/\.(midi?|musicxml|xml|mxl)$/i.test(fichier.name)) throw Error('Format non reconnu — '+fichier.name)
    const cle=normaliser(nom)
    const duo:Duo=paires.get(cle) ?? {nom}
    const type = /\.midi?$/i.test(fichier.name) ? 'son' : 'partition'
    if (duo[type]) throw Error('Deux fichiers du même type — '+nom)
    duo.famille = reunir(duo.famille,famille)
    duo[type]=fichier
    paires.set(cle,duo)
  }
  for (const [cle,{nom,son,partition,famille}] of paires) {
    const avant=existants.find(m=>normaliser(m.nom)===cle)
    const complete=avant && !partages.includes(avant) && ((avant.origine==='midi' && partition && !son) || (avant.origine==='xml' && son && !partition))
    if (avant && !complete) throw Error('Titre déjà présent — '+nom)
    try {
      const xml = partition ? await lirePartition(partition) : avant?.xml
      const piste = son ? ouvrirMidi(nom,new Uint8Array(await son.arrayBuffer())) : avant
      let midi = piste?.midi
      if (partition && xml) {
        const rendu = await graver(xml)
        try { midi ??= rendu.midi } finally { rendu.outil.destroy() }
      }
      if (!midi) throw Error('Aucune interprétation disponible.')
      const classement = avant?.famille ?? famille ?? indication(nom) ??
        estimer((piste ?? ouvrirMidi(nom,octets(midi))).jeu.etapes)
      lot.push({ id:avant?.id ?? id(), nom:avant?.nom ?? nom, famille:classement, midi, xml,
        origine:xml ? (son || avant ? 'paire':'xml') : 'midi' })
    } catch (e) { throw Error(nom+' — '+(e instanceof Error ? e.message : String(e))) }
  }
  const noms = new Map(existants.map(m=>[normaliser(m.nom),m.id]))
  for (const f of lot) {
    const titre = normaliser(f.nom)
    if (noms.has(titre) && noms.get(titre) !== f.id) throw Error('Titre déjà présent — '+f.nom)
    noms.set(titre,f.id)
  }
  const morceaux=lot.map(reconstruire)
  await sauver(lot)
  return morceaux
}
