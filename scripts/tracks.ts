import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Famille } from '../src/apercu.ts'
import type { Fiche } from '../src/jeu.ts'

const folders: Record<Famille,string> = {
  Basses:'bass', Chords:'chords', Riffs:'riffs', Licks:'licks', Turnarounds:'turnarounds',
  'Intros & Endings':'intros-endings', Mixtes:'mixed',
}

// Ne distribuer que les trois fichiers du format Tauri, jamais le dossier entier.
export function readTracks(racine: string): Fiche[] {
  const contenu: Fiche[] = []
  const ids = new Set<string>()
  if (!lstatSync(racine, { throwIfNoEntry:false })?.isDirectory()) return contenu
  for (const famille of Object.keys(folders) as Famille[]) {
    const dossier = join(racine, folders[famille])
    if (!lstatSync(dossier, { throwIfNoEntry:false })?.isDirectory()) continue
    for (const entree of readdirSync(dossier, { withFileTypes:true })) {
      if (!entree.isDirectory() || entree.name.startsWith('.')) continue
      const dir = join(dossier, entree.name)
      const lire = (nom:string) => {
        const chemin = join(dir, nom)
        const stat = lstatSync(chemin, { throwIfNoEntry:false })
        if (!stat) return
        if (!stat.isFile()) throw Error('Fichier attendu dans ' + chemin)
        return readFileSync(chemin)
      }
      const infos = lire('metadata.json')
      if (!infos) continue
      const { id, nom, origine, favorite } = JSON.parse(infos.toString('utf8'))
      const flags = typeof favorite === 'boolean' ? {favorite} : {}
      if (origine === 'catalogue') {
        if (id === 'studio-basse' && famille === 'Basses' && typeof nom === 'string' && nom.trim()) {
          if (ids.has(id)) throw Error('Basse intégrée en double dans ' + dir)
          ids.add(id)
          contenu.push({id,nom,origine,famille,midi:'',...flags})
        }
        continue
      }
      const son = lire('track.mid')
      const xml = lire('score.musicxml')?.toString('utf8')
      if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(id) || ids.has(id)
          || typeof nom !== 'string' || !nom.trim() || !['midi','xml','paire','json'].includes(origine)
          || son?.toString('ascii',0,4) !== 'MThd' || (origine !== 'midi' && !xml)) {
        throw Error('Morceau incomplet ou identifiant en double dans ' + dir)
      }
      ids.add(id)
      contenu.push({ id, nom, origine, famille, midi:son.toString('base64'), xml, ...flags })
    }
  }
  return contenu
}
