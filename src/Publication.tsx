import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Button } from '@pikoloo/darwin-ui/button'
import { Check, CloudUpload, CircleAlert, LoaderCircle } from 'lucide-react'
import type { Morceau } from './jeu'

type Apercu = {
  repo: string
  revision: string
  changes: { label:string, title:string }[]
}
type Etat = 'verification' | 'pret' | 'envoi' | 'deploiement' | 'public' | 'erreur'
const libelles = {
  verification:'Vérification…', pret:'Publier', envoi:'Envoi…',
  deploiement:'Publication…', public:'À jour', erreur:'Vérifier',
}

export default function Publication({ etudes, imports, favoris, disabled }: {
  etudes: Morceau[], imports: Morceau[], favoris:string[], disabled: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [apercu, afficher] = useState<Apercu>()
  const [etat, definir] = useState<Etat>('verification')
  const [erreur, signaler] = useState('')
  const [actualisation, actualiser] = useState(0)
  const envoi = etat === 'envoi'
  const enLigne = useRef('')
  const actif = etat === 'verification' || envoi || etat === 'deploiement'

  useEffect(() => {
    let fini = false
    let timer: number | undefined
    const verifier = async (commit:string, tentative = 0) => {
      try {
        const resultat = await invoke<string>('pages_status', { commit })
        if (fini) return
        if (resultat === 'success') {
          enLigne.current = commit
          return definir('public')
        }
        if (resultat === 'failure') throw Error('Le déploiement a échoué. Consulte GitHub Actions pour le relancer.')
        if (tentative >= 20) throw Error('Le déploiement prend plus de temps que prévu. Vérifie son état sur GitHub Actions.')
        definir('deploiement')
        timer = window.setTimeout(() => void verifier(commit, tentative+1), 8000)
      } catch (e) {
        if (fini) return
        signaler(e instanceof Error ? e.message : String(e))
        definir('erreur')
      }
    }
    const rafraichir = () => {
      if (!dialog.current?.open) actualiser(n => n+1)
    }
    window.addEventListener('focus', rafraichir)
    definir('verification')
    signaler('')
    afficher(undefined)
    invoke<Apercu>('publication_preview').then(data => {
      if (fini) return
      afficher(data)
      if (data.changes.length) definir('pret')
      else if (data.revision === enLigne.current) definir('public')
      else void verifier(data.revision)
    }).catch(e => {
      if (!fini) { signaler(String(e)); definir('erreur') }
    })
    return () => {
      fini = true
      window.clearTimeout(timer)
      window.removeEventListener('focus', rafraichir)
    }
  }, [etudes, imports, favoris, actualisation])

  async function publier() {
    if (!apercu || etat !== 'pret') return
    definir('envoi')
    try {
      await invoke('publish_library', { repo:apercu.repo, revision:apercu.revision })
      dialog.current?.close()
      definir('deploiement')
      actualiser(n => n+1)
    } catch (e) {
      signaler(String(e))
      definir('erreur')
    }
  }

  const Icone = actif ? LoaderCircle : etat === 'public' ? Check : etat === 'erreur' ? CircleAlert : CloudUpload
  return <>
    <Button className="publier" variant="ghost" disabled={disabled || actif}
      title={erreur || 'Publication sur GitHub Pages'} aria-live="polite"
      onClick={() => {
        dialog.current?.showModal()
        if (etat !== 'erreur') actualiser(n => n+1)
      }}>
      <Icone size={16} className={actif ? 'rotation' : undefined}/>{libelles[etat]}
    </Button>
    <dialog className="publication" ref={dialog} aria-labelledby="titre-publication"
      onCancel={e => { if (envoi) e.preventDefault() }}>
      <h1 id="titre-publication">Publier la bibliothèque</h1>
      {erreur ? <p role="alert">{erreur}</p> : apercu?.changes.length ? <>
        <p>Ces changements seront publics sur GitHub Pages via <strong>{apercu.repo}</strong> · main.</p>
        <ul>{apercu.changes.map(({label,title},i) =>
          <li key={i}><span>{label}</span><strong>{title}</strong></li>)}</ul>
      </> : <p>{etat === 'public' ? 'La bibliothèque est à jour sur GitHub Pages.' : libelles[etat]}</p>}
      <footer>
        <Button variant="ghost" disabled={envoi} onClick={() => dialog.current?.close()}>
          {etat === 'pret' ? 'Annuler' : 'Fermer'}
        </Button>
        {erreur ? <Button onClick={() => { signaler(''); actualiser(n => n+1) }}>Revérifier</Button> :
          (etat === 'pret' || envoi) && <Button variant="primary" disabled={envoi} onClick={publier}>
            {envoi ? 'Envoi…' : 'Confirmer la publication'}
          </Button>}
      </footer>
    </dialog>
  </>
}
