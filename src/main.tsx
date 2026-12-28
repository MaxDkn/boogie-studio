import { createRoot } from 'react-dom/client'
import { invoke, isTauri } from '@tauri-apps/api/core'
import App from './App'
import { initialiser } from './collection'
import grilleLocale from '../grille.json'
import '@pikoloo/darwin-ui/styles.css'
import './style.css'

const root = createRoot(document.getElementById('root')!)

async function demarrer() {
  const grille = isTauri() ? await invoke<string[]>('grille_blues') : grilleLocale
  const bibliotheque = await initialiser(grille)
  root.render(<App {...bibliotheque} />)
}

demarrer().catch(erreur => {
  console.error(erreur)
  root.render(<p role="alert">Impossible de charger la grille de blues.</p>)
})
