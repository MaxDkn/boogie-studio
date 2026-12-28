import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Fiche } from './jeu'

function base() {
  return new Promise<IDBDatabase>((ok, echec) => {
    const requete = indexedDB.open('boogie-studio',1)
    requete.onupgradeneeded = () => requete.result.createObjectStore('morceaux',{keyPath:'id'})
    requete.onerror = () => echec(requete.error)
    requete.onsuccess = () => ok(requete.result)
  })
}

export async function lire(): Promise<[Fiche[],string[]]> {
  if (isTauri()) return invoke('lire_collection')
  const db = await base()
  try {
    return await new Promise<[Fiche[],string[]]>((ok,echec) => {
      const r = db.transaction('morceaux').objectStore('morceaux').getAll()
      r.onsuccess = () => ok([r.result.filter((f:Fiche) =>
        f.origine !== 'catalogue' || f.id === 'studio-basse'),[]])
      r.onerror = () => echec(r.error)
    })
  } finally { db.close() }
}

export async function sauver(lot: Fiche[]) {
  if (!lot.length) return
  const fiches = lot.map(({id,nom,famille,midi,xml,origine}) => ({id,nom,famille,midi,xml,origine}))
  if (isTauri()) return invoke<void>('classer',{fiches})
  const db = await base()
  try {
    await new Promise<void>((ok,echec) => {
      const transaction = db.transaction('morceaux','readwrite')
      transaction.oncomplete = () => ok()
      transaction.onabort = () => echec(transaction.error)
      const magasin = transaction.objectStore('morceaux')
      if (fiches.some(f=>f.id==='studio-basse')) {
        const curseur = magasin.openCursor()
        curseur.onsuccess = () => {
          const c = curseur.result
          if (!c) return
          if (c.value.origine==='catalogue' && /^studio-\d+$/.test(c.value.id)) c.delete()
          c.continue()
        }
      }
      for (const f of fiches) magasin.put(f)
    })
  } finally { db.close() }
}
