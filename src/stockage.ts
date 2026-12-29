import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Fiche } from './jeu'

export async function lire(): Promise<[Fiche[],string[],boolean]> {
  if (!isTauri()) return [[],[],false]
  return invoke('lire_collection')
}

export async function sauver(lot: Fiche[]) {
  if (!isTauri()) throw Error('Import disponible uniquement dans l’application de bureau.')
  if (!lot.length) return
  const fiches = lot.map(({id,nom,famille,midi,xml,origine}) => ({id,nom,famille,midi,xml,origine}))
  await invoke<void>('classer',{fiches})
}

export async function setFavorite(track:Fiche, favorite:boolean) {
  if (!isTauri()) throw Error('Favoris en lecture seule sur le web.')
  await invoke<void>('set_favorite', {id:track.id, previous:track.nom, favorite})
}

// Une seule reprise des favoris locaux. Un choix déjà publié reste prioritaire.
export async function migrateFavorites(tracks:Fiche[]) {
  if (!isTauri() || typeof localStorage === 'undefined') return
  const ids = localStorage.getItem('boogie.favoriteIds')
  const saved = ids ?? localStorage.getItem('boogie.favoris')
  if (!saved) return
  const values = JSON.parse(saved)
  if (!Array.isArray(values)) return
  for (const track of tracks) {
    if (track.favorite !== undefined || !values.includes(ids ? track.id : track.nom)) continue
    await setFavorite(track, true)
    track.favorite = true
  }
  localStorage.removeItem('boogie.favoris')
  localStorage.removeItem('boogie.favoriteIds')
}
