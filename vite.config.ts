import { resolve } from 'node:path'
import { verovio } from './scripts/verovio'
import { defineConfig } from 'vite'
import { readTracks } from './scripts/tracks'

// Le catalogue web est un instantané du dépôt. Les imports de Tauri restent
// gérés par Rust sans redémarrage de l'interface pendant une écriture.
export default defineConfig({
  plugins: [{
    name: 'boogie-tracks',
    resolveId(id) {
      if (id === 'virtual:tracks') return '\0' + id
    },
    load(id) {
      if (id !== '\0virtual:tracks') return
      const tracks = readTracks(resolve('tracks'))
      return 'export default ' + JSON.stringify(tracks)
    },
  }, verovio()],
})
