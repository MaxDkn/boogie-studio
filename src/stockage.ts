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
