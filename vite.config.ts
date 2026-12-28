import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { lireProjet } from './scripts/morceaux'

// Le catalogue web est un instantané du dépôt. Les imports de Tauri restent
// gérés par Rust sans redémarrage de l'interface pendant une écriture.
export default defineConfig({
  plugins: [{
    name: 'boogie-morceaux',
    resolveId(id) {
      if (id === 'virtual:morceaux') return '\0' + id
    },
    load(id) {
      if (id !== '\0virtual:morceaux') return
      const morceaux = lireProjet(resolve('Morceaux'))
      return 'export default ' + JSON.stringify(morceaux)
    },
  }],
})
